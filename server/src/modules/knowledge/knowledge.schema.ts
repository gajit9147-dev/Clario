import { z } from 'zod';
import { AppError, type ErrorDetail } from '../../utils/errors.js';
import type { KnowledgeDataset } from './knowledge.types.js';

export class KnowledgeValidationError extends AppError {
  constructor(message: string, details?: readonly ErrorDetail[]) {
    super({
      message,
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      ...(details !== undefined ? { details } : {}),
      isOperational: false,
    });
  }
}

export function normalizeLookupKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toUpperCase();
}

const nonEmptyTrimmedString = z.string().trim().min(1, 'Must be a non-empty string');

const httpUrlSchema = z
  .string()
  .trim()
  .pipe(z.url('Must be a valid URL'))
  .refine(
    (url) => {
      try {
        const parsed = new URL(url);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    },
    { error: 'URL must use http or https protocol' },
  );

export const reviewStatusSchema = z.enum([
  'PENDING_REVIEW',
  'IN_REVIEW',
  'APPROVED',
  'NEEDS_REVISION',
  'DEPRECATED',
]);

export const knowledgeReviewSchema = z.object({
  status: reviewStatusSchema,
  lastReviewedAt: z
    .string()
    .trim()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      error: 'lastReviewedAt must be a valid ISO date string when provided',
    })
    .nullable(),
  reviewerRole: nonEmptyTrimmedString.nullable(),
  notes: nonEmptyTrimmedString.nullable(),
});

export const knowledgeSourceSchema = z.object({
  id: nonEmptyTrimmedString,
  name: nonEmptyTrimmedString,
  publisher: nonEmptyTrimmedString,
  url: httpUrlSchema,
  relevantConcepts: z.array(nonEmptyTrimmedString).min(1, 'At least one relevant concept required'),
  review: knowledgeReviewSchema,
});

export const conceptAliasSchema = z.object({
  alias: nonEmptyTrimmedString,
  kind: z.enum(['ABBREVIATION', 'COMMON_NAME', 'LAB_LABEL']),
});

export const terminologyEntrySchema = z.object({
  system: z.enum(['CLINICAL_TERM', 'LOINC', 'SNOMED_CT']),
  label: nonEmptyTrimmedString,
  code: nonEmptyTrimmedString.optional(),
});

export const medicalConceptSchema = z.object({
  id: nonEmptyTrimmedString,
  canonicalCode: nonEmptyTrimmedString.regex(
    /^[A-Z0-9_-]{1,20}$/,
    'canonicalCode must be uppercase alphanumeric (plus _ or -)',
  ),
  fullName: nonEmptyTrimmedString,
  category: z.enum(['CBC']),
  patientDescription: nonEmptyTrimmedString,
  aliases: z.array(conceptAliasSchema).min(1, 'At least one alias is required'),
  supportedUnits: z.array(nonEmptyTrimmedString),
  terminology: z.array(terminologyEntrySchema),
  synonyms: z.array(nonEmptyTrimmedString),
  sourceIds: z.array(nonEmptyTrimmedString).min(1, 'At least one source reference is required'),
  review: knowledgeReviewSchema,
});

export const knowledgeChunkSchema = z.object({
  id: nonEmptyTrimmedString,
  conceptCode: nonEmptyTrimmedString,
  topic: z.enum(['OVERVIEW', 'MEASUREMENT_PURPOSE', 'UNIT_CONTEXT', 'TERMINOLOGY']),
  title: nonEmptyTrimmedString,
  content: nonEmptyTrimmedString,
  sourceIds: z.array(nonEmptyTrimmedString).min(1, 'At least one source reference is required'),
  review: knowledgeReviewSchema,
});

export const knowledgeDatasetSchema = z.object({
  concepts: z.array(medicalConceptSchema).min(1, 'Knowledge concepts dataset cannot be empty'),
  chunks: z.array(knowledgeChunkSchema),
  sources: z.array(knowledgeSourceSchema).min(1, 'Knowledge sources dataset cannot be empty'),
});

export function validateKnowledgeDataset(raw: unknown): KnowledgeDataset {
  const parsed = knowledgeDatasetSchema.safeParse(raw);
  if (!parsed.success) {
    const details: ErrorDetail[] = parsed.error.issues.map((issue) => ({
      path: issue.path.join('.') || 'dataset',
      message: issue.message,
    }));
    throw new KnowledgeValidationError(
      `Invalid medical knowledge seed data: ${details.map((d) => `${d.path}: ${d.message}`).join('; ')}`,
      details,
    );
  }

  const dataset = parsed.data;
  const errors: ErrorDetail[] = [];

  const sourceIds = new Set<string>();
  for (const [index, source] of dataset.sources.entries()) {
    if (sourceIds.has(source.id)) {
      errors.push({
        path: `sources[${String(index)}].id`,
        message: `Duplicate source id "${source.id}"`,
      });
    }
    sourceIds.add(source.id);
  }

  const conceptIds = new Set<string>();
  const canonicalCodes = new Set<string>();
  const globalAliasOwners = new Map<string, string>();

  for (const [index, concept] of dataset.concepts.entries()) {
    if (conceptIds.has(concept.id)) {
      errors.push({
        path: `concepts[${String(index)}].id`,
        message: `Duplicate concept id "${concept.id}"`,
      });
    }
    conceptIds.add(concept.id);

    const normalizedCode = normalizeLookupKey(concept.canonicalCode);
    if (canonicalCodes.has(normalizedCode)) {
      errors.push({
        path: `concepts[${String(index)}].canonicalCode`,
        message: `Duplicate canonical code "${concept.canonicalCode}"`,
      });
    }
    canonicalCodes.add(normalizedCode);

    for (const sourceId of concept.sourceIds) {
      if (!sourceIds.has(sourceId)) {
        errors.push({
          path: `concepts[${String(index)}].sourceIds`,
          message: `Concept "${concept.canonicalCode}" references unknown sourceId "${sourceId}"`,
        });
      }
    }

    const seenAliasesInConcept = new Set<string>();
    for (const [aliasIndex, aliasEntry] of concept.aliases.entries()) {
      const normalizedAlias = normalizeLookupKey(aliasEntry.alias);
      if (seenAliasesInConcept.has(normalizedAlias)) {
        errors.push({
          path: `concepts[${String(index)}].aliases[${String(aliasIndex)}].alias`,
          message: `Duplicate alias "${aliasEntry.alias}" within concept "${concept.canonicalCode}"`,
        });
      }
      seenAliasesInConcept.add(normalizedAlias);

      const existingOwner = globalAliasOwners.get(normalizedAlias);
      if (existingOwner !== undefined && existingOwner !== concept.canonicalCode) {
        errors.push({
          path: `concepts[${String(index)}].aliases[${String(aliasIndex)}].alias`,
          message: `Alias "${aliasEntry.alias}" collides across concepts "${existingOwner}" and "${concept.canonicalCode}"`,
        });
      }
      globalAliasOwners.set(normalizedAlias, concept.canonicalCode);
    }
  }

  for (const [index, source] of dataset.sources.entries()) {
    for (const code of source.relevantConcepts) {
      if (!canonicalCodes.has(normalizeLookupKey(code))) {
        errors.push({
          path: `sources[${String(index)}].relevantConcepts`,
          message: `Source "${source.id}" references unknown concept code "${code}"`,
        });
      }
    }
  }

  const chunkIds = new Set<string>();
  for (const [index, chunk] of dataset.chunks.entries()) {
    if (chunkIds.has(chunk.id)) {
      errors.push({
        path: `chunks[${String(index)}].id`,
        message: `Duplicate chunk id "${chunk.id}"`,
      });
    }
    chunkIds.add(chunk.id);

    if (!canonicalCodes.has(normalizeLookupKey(chunk.conceptCode))) {
      errors.push({
        path: `chunks[${String(index)}].conceptCode`,
        message: `Chunk "${chunk.id}" references unknown conceptCode "${chunk.conceptCode}"`,
      });
    }

    for (const sourceId of chunk.sourceIds) {
      if (!sourceIds.has(sourceId)) {
        errors.push({
          path: `chunks[${String(index)}].sourceIds`,
          message: `Chunk "${chunk.id}" references unknown sourceId "${sourceId}"`,
        });
      }
    }
  }

  if (errors.length > 0) {
    throw new KnowledgeValidationError(
      `Medical knowledge integrity check failed: ${errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`,
      errors,
    );
  }

  return dataset as KnowledgeDataset;
}
