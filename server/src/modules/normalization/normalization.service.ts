import type { ExtractedObservation } from '../extraction/index.js';
import type { KnowledgeService, MedicalConcept } from '../knowledge/index.js';
import {
  areUnitsCompatible,
  convertBetweenVerifiedUnits,
  resolveVerifiedUnit,
  type UnitDimension,
  type VerifiedUnitDefinition,
} from './unit-registry.js';

export interface NormalizedUnitResult {
  readonly originalUnit: string | null;
  readonly resolved: VerifiedUnitDefinition | null;
  readonly isSupportedForConcept: boolean;
}

export interface NormalizedConceptMatch {
  readonly canonicalCode: string;
  readonly concept: MedicalConcept;
}

export type NormalizationStatus =
  'MATCHED' | 'UNMAPPED_CONCEPT' | 'MISSING_UNIT' | 'UNKNOWN_UNIT' | 'INCOMPATIBLE_UNIT';

export interface NormalizedObservation {
  readonly observationId: string;
  readonly rawTestName: string;
  readonly canonicalConceptCode: string | null;
  readonly medicalName: string | null;
  readonly originalUnit: string | null;
  readonly normalizedUnit: string | null;
  readonly unitDimension: UnitDimension | null;
  readonly isUnitSupportedForConcept: boolean;
  readonly normalizationStatus: NormalizationStatus;
  readonly verificationStatus: ExtractedObservation['verificationStatus'];
}

export interface NormalizationService {
  resolveConcept(rawTestName: string): NormalizedConceptMatch | null;
  normalizeUnitForConcept(rawUnit: string | null, concept: MedicalConcept): NormalizedUnitResult;
  normalizeObservation(observation: ExtractedObservation): NormalizedObservation;
  normalizeObservations(
    observations: readonly ExtractedObservation[],
  ): readonly NormalizedObservation[];
  areUnitsCompatible(unitA: VerifiedUnitDefinition, unitB: VerifiedUnitDefinition): boolean;
  convertValue(
    value: number,
    from: VerifiedUnitDefinition,
    to: VerifiedUnitDefinition,
  ): number | null;
}

export function createNormalizationService(
  knowledgeService: KnowledgeService,
): NormalizationService {
  function resolveConcept(rawTestName: string): NormalizedConceptMatch | null {
    const match = knowledgeService.lookupConcept(rawTestName);
    if (match === null) {
      return null;
    }
    return {
      canonicalCode: match.concept.canonicalCode,
      concept: match.concept,
    };
  }

  function normalizeUnitForConcept(
    rawUnit: string | null,
    concept: MedicalConcept,
  ): NormalizedUnitResult {
    if (rawUnit === null || rawUnit.trim().length === 0) {
      return {
        originalUnit: rawUnit,
        resolved: null,
        isSupportedForConcept: false,
      };
    }

    const resolved = resolveVerifiedUnit(rawUnit);
    if (resolved === null) {
      return {
        originalUnit: rawUnit,
        resolved: null,
        isSupportedForConcept: false,
      };
    }

    const supportedResolved = concept.supportedUnits
      .map((unit) => resolveVerifiedUnit(unit))
      .filter((unit): unit is VerifiedUnitDefinition => unit !== null);

    const isSupportedForConcept = supportedResolved.some(
      (supported) => supported.canonicalUnit === resolved.canonicalUnit,
    );

    return {
      originalUnit: rawUnit,
      resolved,
      isSupportedForConcept,
    };
  }

  function normalizeObservation(observation: ExtractedObservation): NormalizedObservation {
    const conceptMatch = resolveConcept(observation.rawTestName);
    if (conceptMatch === null) {
      return {
        observationId: observation.id,
        rawTestName: observation.rawTestName,
        canonicalConceptCode: null,
        medicalName: null,
        originalUnit: observation.rawUnit,
        normalizedUnit: null,
        unitDimension: null,
        isUnitSupportedForConcept: false,
        normalizationStatus: 'UNMAPPED_CONCEPT',
        verificationStatus: observation.verificationStatus,
      };
    }

    const unitResult = normalizeUnitForConcept(observation.rawUnit, conceptMatch.concept);
    let normalizationStatus: NormalizationStatus = 'MATCHED';
    if (observation.rawUnit === null || observation.rawUnit.trim().length === 0) {
      normalizationStatus = 'MISSING_UNIT';
    } else if (unitResult.resolved === null) {
      normalizationStatus = 'UNKNOWN_UNIT';
    } else if (!unitResult.isSupportedForConcept) {
      normalizationStatus = 'INCOMPATIBLE_UNIT';
    }

    return {
      observationId: observation.id,
      rawTestName: observation.rawTestName,
      canonicalConceptCode: conceptMatch.canonicalCode,
      medicalName: conceptMatch.concept.fullName,
      originalUnit: observation.rawUnit,
      normalizedUnit: unitResult.resolved?.canonicalUnit ?? null,
      unitDimension: unitResult.resolved?.dimension ?? null,
      isUnitSupportedForConcept: unitResult.isSupportedForConcept,
      normalizationStatus,
      verificationStatus: observation.verificationStatus,
    };
  }

  return {
    resolveConcept,
    normalizeUnitForConcept,
    normalizeObservation,
    normalizeObservations(observations: readonly ExtractedObservation[]) {
      return observations.map((obs) => normalizeObservation(obs));
    },
    areUnitsCompatible,
    convertValue: convertBetweenVerifiedUnits,
  };
}
