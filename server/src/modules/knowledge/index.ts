export {
  KnowledgeValidationError,
  normalizeLookupKey,
  validateKnowledgeDataset,
} from './knowledge.schema.js';
export { loadKnowledgeServiceFromDirectory } from './knowledge.loader.js';
export { createKnowledgeServiceFromData, type KnowledgeService } from './knowledge.service.js';
export type {
  AliasKind,
  ChunkTopic,
  ConceptAlias,
  ConceptCategory,
  ConceptLookupResult,
  KnowledgeChunk,
  KnowledgeDataset,
  KnowledgeReview,
  KnowledgeSource,
  LookupMatchType,
  MedicalConcept,
  ReviewStatus,
  TerminologyEntry,
  TerminologySystem,
} from './knowledge.types.js';
