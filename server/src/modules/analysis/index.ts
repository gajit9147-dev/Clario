export { createAnalysisService, type AnalysisService } from './analysis.service.js';
export type {
  AnalysisObservationInput,
  AnalysisResult,
  ComparisonStatus,
  ParsedRangeBounds,
  RangeKind,
  ValueSourceKind,
} from './analysis.types.js';
export {
  parseReferenceRange,
  parseStrictFiniteNumber,
  type RangeParseOutcome,
} from './range-parser.js';
