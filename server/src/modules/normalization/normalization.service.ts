import type { KnowledgeService, MedicalConcept } from '../knowledge/index.js';
import {
  areUnitsCompatible,
  convertBetweenVerifiedUnits,
  resolveVerifiedUnit,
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

export interface NormalizationService {
  resolveConcept(rawTestName: string): NormalizedConceptMatch | null;
  normalizeUnitForConcept(rawUnit: string | null, concept: MedicalConcept): NormalizedUnitResult;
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
  return {
    resolveConcept(rawTestName: string): NormalizedConceptMatch | null {
      const match = knowledgeService.lookupConcept(rawTestName);
      if (match === null) {
        return null;
      }
      return {
        canonicalCode: match.concept.canonicalCode,
        concept: match.concept,
      };
    },

    normalizeUnitForConcept(rawUnit: string | null, concept: MedicalConcept): NormalizedUnitResult {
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
        (supported) => supported.dimension === resolved.dimension,
      );

      return {
        originalUnit: rawUnit,
        resolved,
        isSupportedForConcept,
      };
    },

    areUnitsCompatible,
    convertValue: convertBetweenVerifiedUnits,
  };
}
