import { isObservationVerified } from '../extraction/index.js';
import { resolveVerifiedUnit, type NormalizationService } from '../normalization/index.js';
import type {
  AnalysisObservationInput,
  AnalysisResult,
  ComparisonStatus,
  ParsedRangeBounds,
} from './analysis.types.js';
import { parseReferenceRange, parseStrictFiniteNumber } from './range-parser.js';

export interface AnalysisService {
  analyzeObservation(input: AnalysisObservationInput): AnalysisResult;
  analyzeObservations(inputs: readonly AnalysisObservationInput[]): readonly AnalysisResult[];
}

function resolveObservationId(input: AnalysisObservationInput): string | undefined {
  const candidate = input.observationId ?? input.id;
  if (candidate === undefined) {
    return undefined;
  }
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function buildNotAssessedResult(
  input: AnalysisObservationInput,
  reason: string,
  partial?: {
    canonicalConceptCode?: string | null;
    medicalName?: string | null;
    parsedNumericValue?: number | null;
    normalizedUnit?: string | null;
    parsedRangeBounds?: ParsedRangeBounds | null;
  },
): AnalysisResult {
  const observationId = resolveObservationId(input);
  return {
    ...(observationId !== undefined ? { observationId } : {}),
    canonicalConceptCode: partial?.canonicalConceptCode ?? null,
    medicalName: partial?.medicalName ?? null,
    originalValue: input.rawValue,
    originalUnit: input.rawUnit,
    parsedNumericValue: partial?.parsedNumericValue ?? null,
    normalizedUnit: partial?.normalizedUnit ?? null,
    originalReferenceRangeText: input.rawReferenceRange,
    parsedRangeBounds: partial?.parsedRangeBounds ?? null,
    comparisonStatus: 'NOT_ASSESSED',
    assessmentReason: reason,
    verificationStatus: input.verificationStatus,
  };
}

function evaluateAgainstBounds(
  value: number,
  bounds: ParsedRangeBounds,
): { status: Exclude<ComparisonStatus, 'NOT_ASSESSED'>; reason: string } {
  if (bounds.lowerBound !== null) {
    const below = bounds.lowerInclusive ? value < bounds.lowerBound : value <= bounds.lowerBound;
    if (below) {
      return {
        status: 'BELOW_RANGE',
        reason: bounds.lowerInclusive
          ? `Value (${String(value)}) is below the inclusive lower bound (${String(bounds.lowerBound)})`
          : `Value (${String(value)}) does not exceed the exclusive lower bound (${String(bounds.lowerBound)})`,
      };
    }
  }

  if (bounds.upperBound !== null) {
    const above = bounds.upperInclusive ? value > bounds.upperBound : value >= bounds.upperBound;
    if (above) {
      return {
        status: 'ABOVE_RANGE',
        reason: bounds.upperInclusive
          ? `Value (${String(value)}) is above the inclusive upper bound (${String(bounds.upperBound)})`
          : `Value (${String(value)}) is at or above the exclusive upper bound (${String(bounds.upperBound)})`,
      };
    }
  }

  return {
    status: 'WITHIN_RANGE',
    reason: `Value (${String(value)}) is within the supplied laboratory reference range`,
  };
}

export function createAnalysisService(normalizationService: NormalizationService): AnalysisService {
  function analyzeObservation(input: AnalysisObservationInput): AnalysisResult {
    const conceptMatch = normalizationService.resolveConcept(input.rawTestName);
    const canonicalCode = conceptMatch?.canonicalCode ?? null;
    const medicalName = conceptMatch?.concept.fullName ?? null;

    if (!isObservationVerified(input.verificationStatus)) {
      return buildNotAssessedResult(
        input,
        `Observation has verification status "${input.verificationStatus}" and must be confirmed before comparison`,
        { canonicalConceptCode: canonicalCode, medicalName },
      );
    }

    if (conceptMatch === null) {
      return buildNotAssessedResult(
        input,
        `Test name "${input.rawTestName}" does not match a known CBC concept`,
      );
    }

    const parsedValue = parseStrictFiniteNumber(input.rawValue);
    if (parsedValue === null) {
      return buildNotAssessedResult(
        input,
        'Observed value is missing, qualitative, or not a valid finite number',
        { canonicalConceptCode: canonicalCode, medicalName },
      );
    }

    const unitResult = normalizationService.normalizeUnitForConcept(
      input.rawUnit,
      conceptMatch.concept,
    );
    if (unitResult.resolved === null) {
      return buildNotAssessedResult(
        input,
        input.rawUnit === null || input.rawUnit.trim().length === 0
          ? 'Result unit is missing'
          : `Result unit "${input.rawUnit}" is unknown or unverified`,
        {
          canonicalConceptCode: canonicalCode,
          medicalName,
          parsedNumericValue: parsedValue,
        },
      );
    }

    if (!unitResult.isSupportedForConcept) {
      return buildNotAssessedResult(
        input,
        `Unit "${unitResult.resolved.canonicalUnit}" is incompatible with CBC concept "${canonicalCode ?? ''}"`,
        {
          canonicalConceptCode: canonicalCode,
          medicalName,
          parsedNumericValue: parsedValue,
          normalizedUnit: unitResult.resolved.canonicalUnit,
        },
      );
    }

    const rangeOutcome = parseReferenceRange(input.rawReferenceRange);
    if (!rangeOutcome.ok) {
      return buildNotAssessedResult(input, rangeOutcome.reason, {
        canonicalConceptCode: canonicalCode,
        medicalName,
        parsedNumericValue: parsedValue,
        normalizedUnit: unitResult.resolved.canonicalUnit,
      });
    }

    let comparableValue = parsedValue;
    if (
      input.rawReferenceRangeUnit !== undefined &&
      input.rawReferenceRangeUnit !== null &&
      input.rawReferenceRangeUnit.trim().length > 0
    ) {
      const rangeUnit = resolveVerifiedUnit(input.rawReferenceRangeUnit);
      if (
        rangeUnit === null ||
        !normalizationService.areUnitsCompatible(unitResult.resolved, rangeUnit)
      ) {
        return buildNotAssessedResult(
          input,
          `Reference range unit "${input.rawReferenceRangeUnit}" is incompatible with result unit "${unitResult.resolved.canonicalUnit}"`,
          {
            canonicalConceptCode: canonicalCode,
            medicalName,
            parsedNumericValue: parsedValue,
            normalizedUnit: unitResult.resolved.canonicalUnit,
            parsedRangeBounds: rangeOutcome.bounds,
          },
        );
      }

      const converted = normalizationService.convertValue(
        parsedValue,
        unitResult.resolved,
        rangeUnit,
      );
      if (converted === null || !Number.isFinite(converted)) {
        return buildNotAssessedResult(
          input,
          'Explicit unit conversion failed for supplied reference range unit',
          {
            canonicalConceptCode: canonicalCode,
            medicalName,
            parsedNumericValue: parsedValue,
            normalizedUnit: unitResult.resolved.canonicalUnit,
            parsedRangeBounds: rangeOutcome.bounds,
          },
        );
      }
      comparableValue = converted;
    }

    const evaluation = evaluateAgainstBounds(comparableValue, rangeOutcome.bounds);
    const observationId = resolveObservationId(input);
    return {
      ...(observationId !== undefined ? { observationId } : {}),
      canonicalConceptCode: canonicalCode,
      medicalName,
      originalValue: input.rawValue,
      originalUnit: input.rawUnit,
      parsedNumericValue: parsedValue,
      normalizedUnit: unitResult.resolved.canonicalUnit,
      originalReferenceRangeText: input.rawReferenceRange,
      parsedRangeBounds: rangeOutcome.bounds,
      comparisonStatus: evaluation.status,
      assessmentReason: evaluation.reason,
      verificationStatus: input.verificationStatus,
    };
  }

  return {
    analyzeObservation,
    analyzeObservations(inputs: readonly AnalysisObservationInput[]): readonly AnalysisResult[] {
      return inputs.map((item) => analyzeObservation(item));
    },
  };
}
