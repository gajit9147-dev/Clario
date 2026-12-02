export type ReviewStatus =
  'PENDING_REVIEW' | 'IN_REVIEW' | 'APPROVED' | 'NEEDS_REVISION' | 'DEPRECATED';

export interface KnowledgeReview {
  readonly status: ReviewStatus;
  readonly lastReviewedAt: string | null;
  readonly reviewerRole: string | null;
  readonly notes: string | null;
}

export interface KnowledgeSource {
  readonly id: string;
  readonly name: string;
  readonly publisher: string;
  readonly url: string;
  readonly relevantConcepts: readonly string[];
  readonly review: KnowledgeReview;
}

export type AliasKind = 'ABBREVIATION' | 'COMMON_NAME' | 'LAB_LABEL';

export interface ConceptAlias {
  readonly alias: string;
  readonly kind: AliasKind;
}

export type TerminologySystem = 'CLINICAL_TERM' | 'LOINC' | 'SNOMED_CT';

export interface TerminologyEntry {
  readonly system: TerminologySystem;
  readonly label: string;
  readonly code?: string;
}

export type ConceptCategory = 'CBC';

export interface MedicalConcept {
  readonly id: string;
  readonly canonicalCode: string;
  readonly fullName: string;
  readonly category: ConceptCategory;
  readonly patientDescription: string;
  readonly aliases: readonly ConceptAlias[];
  readonly supportedUnits: readonly string[];
  readonly terminology: readonly TerminologyEntry[];
  readonly synonyms: readonly string[];
  readonly sourceIds: readonly string[];
  readonly review: KnowledgeReview;
}

export type ChunkTopic = 'OVERVIEW' | 'MEASUREMENT_PURPOSE' | 'UNIT_CONTEXT' | 'TERMINOLOGY';

export interface KnowledgeChunk {
  readonly id: string;
  readonly conceptCode: string;
  readonly topic: ChunkTopic;
  readonly title: string;
  readonly content: string;
  readonly sourceIds: readonly string[];
  readonly review: KnowledgeReview;
}

export interface KnowledgeDataset {
  readonly concepts: readonly MedicalConcept[];
  readonly chunks: readonly KnowledgeChunk[];
  readonly sources: readonly KnowledgeSource[];
}

export type LookupMatchType = 'CANONICAL_CODE' | 'ALIAS';

export interface ConceptLookupResult {
  readonly matchType: LookupMatchType;
  readonly matchedOn: string;
  readonly normalizedQuery: string;
  readonly concept: MedicalConcept;
  readonly chunks: readonly KnowledgeChunk[];
  readonly sources: readonly KnowledgeSource[];
}
