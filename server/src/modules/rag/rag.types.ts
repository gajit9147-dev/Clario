import type { KnowledgeChunk, KnowledgeSource, TerminologyEntry } from '../knowledge/index.js';

export interface ApprovedKnowledgeBundle {
  readonly canonicalCode: string;
  readonly medicalName: string;
  readonly approvedDescription: string;
  readonly terminology: readonly TerminologyEntry[];
  readonly approvedChunks: readonly KnowledgeChunk[];
  readonly approvedSources: readonly KnowledgeSource[];
  readonly reviewStatus: 'APPROVED';
}

export type RagRetrievalStatus = 'AVAILABLE' | 'UNAVAILABLE_UNAPPROVED' | 'NOT_FOUND';

export interface RagRetrievalResult {
  readonly status: RagRetrievalStatus;
  readonly matchedQuery: string;
  readonly bundle: ApprovedKnowledgeBundle | null;
  readonly excludedChunkCount: number;
  readonly excludedSourceCount: number;
  readonly reason: string;
}
