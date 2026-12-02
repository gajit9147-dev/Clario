export {
  createNormalizationService,
  type NormalizationService,
  type NormalizationStatus,
  type NormalizedConceptMatch,
  type NormalizedObservation,
  type NormalizedUnitResult,
} from './normalization.service.js';
export {
  areUnitsCompatible,
  convertBetweenVerifiedUnits,
  normalizeUnitString,
  resolveVerifiedUnit,
  type UnitDimension,
  type VerifiedUnitDefinition,
} from './unit-registry.js';
