import { isObservationVerified } from '../extraction/index.js';
import { resolveVerifiedUnit, type NormalizationService } from '../normalization/index.js';
import type {
  AnalysisObservationInput,
  AnalysisResult,
  ComparisonStatus,
  ParsedRangeBounds,
  ValueSourceKind,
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

export function describeValueSource(input: AnalysisObservationInput): {
  valueSource: ValueSourceKind;
  valueSourceLabel: string;
} {
  switch (input.provenance?.source) {
    case 'MANUAL':
    case 'TEXT_PASTE':
      return {
        valueSource: 'USER_ENTERED',
        valueSourceLabel: 'Entered by you. Clario has not checked it against a laboratory report.',
      };
    case 'PDF_TEXT':
      return {
        valueSource: 'PDF_TEXT_EXTRACTED',
        valueSourceLabel:
          'Extracted automatically from your PDF. Only trusted after you confirmed it against your report.',
      };
    case 'OCR':
      return {
        valueSource: 'OCR_EXTRACTED',
        valueSourceLabel:
          'Read from a scanned image by OCR, which can misread digits. Only trusted after you confirmed it against your report.',
      };
    default:
      return {
        valueSource: 'UNKNOWN',
        valueSourceLabel: 'The origin of this value is not recorded.',
      };
  }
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
    ...describeValueSource(input),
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

function observationSignature(result: AnalysisResult): string {
  return [
    String(result.parsedNumericValue),
    result.normalizedUnit ?? '',
    (result.originalReferenceRangeText ?? '').replace(/\s+/g, '').toLowerCase(),
  ].join('|');
}

/**
 * When the same CBC test appears more than once with different value, unit or range, Clario cannot
 * know which entry is right. Every conflicting assessed entry becomes NOT_ASSESSED instead of
 * silently picking one.
 */
function flagConflictingDuplicates(
  inputs: readonly AnalysisObservationInput[],
  results: readonly AnalysisResult[],
): readonly AnalysisResult[] {
  const signaturesByConcept = new Map<string, Set<string>>();
  results.forEach((result, index) => {
    const input = inputs[index];
    if (
      input === undefined ||
      result.canonicalConceptCode === null ||
      result.comparisonStatus === 'NOT_ASSESSED'
    ) {
      return;
    }
    const set = signaturesByConcept.get(result.canonicalConceptCode) ?? new Set<string>();
    set.add(observationSignature(result));
    signaturesByConcept.set(result.canonicalConceptCode, set);
  });

  return results.map((result, index) => {
    const input = inputs[index];
    if (
      input === undefined ||
      result.canonicalConceptCode === null ||
      result.comparisonStatus === 'NOT_ASSESSED' ||
      (signaturesByConcept.get(result.canonicalConceptCode)?.size ?? 0) < 2
    ) {
      return result;
    }
    return buildNotAssessedResult(
      input,
      'This test appears more than once with different values, units or ranges. Clario cannot tell which entry is correct, so it did not compare any of them. Please keep only the correct row',
      {
        canonicalConceptCode: result.canonicalConceptCode,
        medicalName: result.medicalName,
        parsedNumericValue: result.parsedNumericValue,
        normalizedUnit: result.normalizedUnit,
        parsedRangeBounds: result.parsedRangeBounds,
      },
    );
  });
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

    if (parsedValue < 0) {
      return buildNotAssessedResult(
        input,
        'Observed value is negative, which a CBC measurement cannot be. Please check it against your report',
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

    const impossibleFraction =
      (unitResult.resolved.canonicalUnit === '%' && parsedValue > 100) ||
      (unitResult.resolved.canonicalUnit === 'L/L' && parsedValue > 1);
    if (impossibleFraction) {
      return buildNotAssessedResult(
        input,
        `Observed value (${String(parsedValue)} ${unitResult.resolved.canonicalUnit}) is not a possible fraction. Please check the value and unit against your report`,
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
    if (comparableValue !== parsedValue) {
      evaluation.reason = `${evaluation.reason}. Your value of ${String(parsedValue)} ${unitResult.resolved.canonicalUnit} was converted to ${String(comparableValue)} to match the unit of the supplied range, using a fixed unit conversion`;
    }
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
      ...describeValueSource(input),
    };
  }

  return {
    analyzeObservation,
    analyzeObservations(inputs: readonly AnalysisObservationInput[]): readonly AnalysisResult[] {
      const results = inputs.map((item) => analyzeObservation(item));
      return flagConflictingDuplicates(inputs, results);
    },
  };
}
