import { normalizeLookupKey, validateKnowledgeDataset } from './knowledge.schema.js';
import type {
  ConceptLookupResult,
  KnowledgeChunk,
  KnowledgeDataset,
  KnowledgeSource,
  LookupMatchType,
  MedicalConcept,
} from './knowledge.types.js';

export interface KnowledgeService {
  listConcepts(): readonly MedicalConcept[];
  listSources(): readonly KnowledgeSource[];
  getConceptByCode(code: string): ConceptLookupResult | null;
  lookupConcept(query: string): ConceptLookupResult | null;
}

export function createKnowledgeServiceFromData(rawDataset: unknown): KnowledgeService {
  const dataset: KnowledgeDataset = validateKnowledgeDataset(rawDataset);

  const sortedConcepts = [...dataset.concepts].sort((a, b) =>
    a.canonicalCode.localeCompare(b.canonicalCode),
  );
  const sortedSources = [...dataset.sources].sort((a, b) => a.id.localeCompare(b.id));

  const sourceById = new Map<string, KnowledgeSource>();
  for (const source of sortedSources) {
    sourceById.set(source.id, source);
  }

  const conceptByCanonicalKey = new Map<string, MedicalConcept>();
  const aliasIndex = new Map<string, { concept: MedicalConcept; matchedAlias: string }>();

  for (const concept of sortedConcepts) {
    conceptByCanonicalKey.set(normalizeLookupKey(concept.canonicalCode), concept);

    for (const aliasEntry of concept.aliases) {
      const normalizedAlias = normalizeLookupKey(aliasEntry.alias);
      if (!aliasIndex.has(normalizedAlias)) {
        aliasIndex.set(normalizedAlias, {
          concept,
          matchedAlias: aliasEntry.alias,
        });
      }
    }
  }

  const chunksByConceptCode = new Map<string, KnowledgeChunk[]>();
  const sortedChunks = [...dataset.chunks].sort((a, b) => a.id.localeCompare(b.id));
  for (const chunk of sortedChunks) {
    const key = normalizeLookupKey(chunk.conceptCode);
    const list = chunksByConceptCode.get(key) ?? [];
    list.push(chunk);
    chunksByConceptCode.set(key, list);
  }

  function buildLookupResult(
    concept: MedicalConcept,
    matchType: LookupMatchType,
    matchedOn: string,
    normalizedQuery: string,
  ): ConceptLookupResult {
    const chunks = chunksByConceptCode.get(normalizeLookupKey(concept.canonicalCode)) ?? [];
    const referencedSourceIds = new Set<string>(concept.sourceIds);
    for (const chunk of chunks) {
      for (const sourceId of chunk.sourceIds) {
        referencedSourceIds.add(sourceId);
      }
    }

    const sources: KnowledgeSource[] = [];
    for (const sourceId of [...referencedSourceIds].sort((a, b) => a.localeCompare(b))) {
      const source = sourceById.get(sourceId);
      if (source !== undefined) {
        sources.push(source);
      }
    }

    return {
      matchType,
      matchedOn,
      normalizedQuery,
      concept,
      chunks,
      sources,
    };
  }

  return {
    listConcepts(): readonly MedicalConcept[] {
      return sortedConcepts;
    },

    listSources(): readonly KnowledgeSource[] {
      return sortedSources;
    },

    getConceptByCode(code: string): ConceptLookupResult | null {
      const normalized = normalizeLookupKey(code);
      if (normalized.length === 0) {
        return null;
      }

      const concept = conceptByCanonicalKey.get(normalized);
      if (concept === undefined) {
        return null;
      }

      return buildLookupResult(concept, 'CANONICAL_CODE', concept.canonicalCode, normalized);
    },

    lookupConcept(query: string): ConceptLookupResult | null {
      const normalized = normalizeLookupKey(query);
      if (normalized.length === 0) {
        return null;
      }

      const canonicalMatch = conceptByCanonicalKey.get(normalized);
      if (canonicalMatch !== undefined) {
        return buildLookupResult(
          canonicalMatch,
          'CANONICAL_CODE',
          canonicalMatch.canonicalCode,
          normalized,
        );
      }

      const aliasMatch = aliasIndex.get(normalized);
      if (aliasMatch !== undefined) {
        return buildLookupResult(aliasMatch.concept, 'ALIAS', aliasMatch.matchedAlias, normalized);
      }

      return null;
    },
  };
}
