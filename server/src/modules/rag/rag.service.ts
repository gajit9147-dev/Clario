import type {
  ConceptLookupResult,
  KnowledgeChunk,
  KnowledgeService,
  KnowledgeSource,
} from '../knowledge/index.js';
import type { RagRetrievalResult } from './rag.types.js';

export interface RagService {
  retrieveApprovedKnowledge(conceptCodeOrAlias: string): RagRetrievalResult;
}

export function createRagService(knowledgeService: KnowledgeService): RagService {
  return {
    retrieveApprovedKnowledge(conceptCodeOrAlias: string): RagRetrievalResult {
      const normalizedInput = conceptCodeOrAlias.trim();
      if (normalizedInput.length === 0) {
        return {
          status: 'NOT_FOUND',
          matchedQuery: '',
          bundle: null,
          excludedChunkCount: 0,
          excludedSourceCount: 0,
          reason: 'Concept query is empty',
        };
      }

      const lookup: ConceptLookupResult | null =
        knowledgeService.getConceptByCode(normalizedInput) ??
        knowledgeService.lookupConcept(normalizedInput);

      if (lookup === null) {
        return {
          status: 'NOT_FOUND',
          matchedQuery: normalizedInput,
          bundle: null,
          excludedChunkCount: 0,
          excludedSourceCount: 0,
          reason: `No CBC concept matched "${normalizedInput}"`,
        };
      }

      const { concept, chunks, sources } = lookup;

      if (concept.review.status !== 'APPROVED') {
        return {
          status: 'UNAVAILABLE_UNAPPROVED',
          matchedQuery: concept.canonicalCode,
          bundle: null,
          excludedChunkCount: chunks.length,
          excludedSourceCount: sources.length,
          reason: `Concept "${concept.canonicalCode}" has review status "${concept.review.status}" and cannot be presented as medically verified`,
        };
      }

      const approvedSources: KnowledgeSource[] = sources.filter(
        (source) => source.review.status === 'APPROVED',
      );
      const approvedSourceIds = new Set(approvedSources.map((s) => s.id));
      const excludedSourceCount = sources.length - approvedSources.length;

      const approvedChunks: KnowledgeChunk[] = chunks.filter(
        (chunk) =>
          chunk.review.status === 'APPROVED' &&
          chunk.sourceIds.some((sourceId) => approvedSourceIds.has(sourceId)),
      );
      const excludedChunkCount = chunks.length - approvedChunks.length;

      if (approvedSources.length === 0 || approvedChunks.length === 0) {
        return {
          status: 'UNAVAILABLE_UNAPPROVED',
          matchedQuery: concept.canonicalCode,
          bundle: null,
          excludedChunkCount,
          excludedSourceCount,
          reason: `Concept "${concept.canonicalCode}" has no medically approved knowledge chunks with approved sources`,
        };
      }

      const referencedApprovedSourceIds = new Set<string>();
      for (const id of concept.sourceIds) {
        if (approvedSourceIds.has(id)) {
          referencedApprovedSourceIds.add(id);
        }
      }
      for (const chunk of approvedChunks) {
        for (const id of chunk.sourceIds) {
          if (approvedSourceIds.has(id)) {
            referencedApprovedSourceIds.add(id);
          }
        }
      }

      const usedApprovedSources = approvedSources.filter((source) =>
        referencedApprovedSourceIds.has(source.id),
      );

      if (usedApprovedSources.length === 0) {
        return {
          status: 'UNAVAILABLE_UNAPPROVED',
          matchedQuery: concept.canonicalCode,
          bundle: null,
          excludedChunkCount,
          excludedSourceCount,
          reason: `Concept "${concept.canonicalCode}" lacks verified approved source metadata`,
        };
      }

      return {
        status: 'AVAILABLE',
        matchedQuery: concept.canonicalCode,
        bundle: {
          canonicalCode: concept.canonicalCode,
          medicalName: concept.fullName,
          approvedDescription: concept.patientDescription,
          terminology: concept.terminology,
          approvedChunks,
          approvedSources: usedApprovedSources,
          reviewStatus: 'APPROVED',
        },
        excludedChunkCount,
        excludedSourceCount,
        reason: 'Approved medical knowledge retrieved deterministically',
      };
    },
  };
}
