export {
  createNormalizationService,
  type NormalizationService,
  type NormalizedConceptMatch,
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
