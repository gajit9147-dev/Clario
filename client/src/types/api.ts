import * as z from 'zod/mini';

export const verificationStatusSchema = z.enum([
  'UNVERIFIED',
  'CONFIRMED',
  'CORRECTED',
  'REJECTED',
]);
export type VerificationStatus = z.infer<typeof verificationStatusSchema>;

export const comparisonStatusSchema = z.enum([
  'BELOW_RANGE',
  'WITHIN_RANGE',
  'ABOVE_RANGE',
  'NOT_ASSESSED',
]);
export type ComparisonStatus = z.infer<typeof comparisonStatusSchema>;

export const observationProvenanceSchema = z.object({
  source: z.enum(['MANUAL', 'TEXT_PASTE', 'PDF_TEXT', 'OCR']),
  confidence: z.nullable(z.number()),
  page: z.nullable(z.number()),
  reviewFlags: z.array(
    z.enum([
      'LOW_OCR_CONFIDENCE',
      'AMBIGUOUS_CHARACTERS',
      'MISSING_UNIT',
      'MISSING_REFERENCE_RANGE',
    ]),
  ),
});
export type ObservationProvenance = z.infer<typeof observationProvenanceSchema>;

export const unmatchedLineSchema = z.object({
  text: z.string(),
  page: z.nullable(z.number()),
  reason: z.enum(['NOT_RECOGNIZED', 'LOW_OCR_CONFIDENCE', 'AMBIGUOUS_CHARACTERS']),
});
export type UnmatchedLine = z.infer<typeof unmatchedLineSchema>;

export const extractedObservationSchema = z.object({
  id: z.string(),
  rawTestName: z.string(),
  rawValue: z.union([z.string(), z.number(), z.null()]),
  rawUnit: z.nullable(z.string()),
  rawReferenceRange: z.nullable(z.string()),
  verificationStatus: verificationStatusSchema,
  confirmedAt: z.nullable(z.string()),
  provenance: z.optional(observationProvenanceSchema),
});
export type ExtractedObservation = z.infer<typeof extractedObservationSchema>;

export const normalizedObservationSchema = z.object({
  observationId: z.string(),
  rawTestName: z.string(),
  canonicalConceptCode: z.nullable(z.string()),
  medicalName: z.nullable(z.string()),
  originalUnit: z.nullable(z.string()),
  normalizedUnit: z.nullable(z.string()),
  unitDimension: z.nullable(z.string()),
  isUnitSupportedForConcept: z.boolean(),
  normalizationStatus: z.enum([
    'MATCHED',
    'UNMAPPED_CONCEPT',
    'MISSING_UNIT',
    'UNKNOWN_UNIT',
    'INCOMPATIBLE_UNIT',
  ]),
  verificationStatus: verificationStatusSchema,
});
export type NormalizedObservation = z.infer<typeof normalizedObservationSchema>;

export const parsedRangeBoundsSchema = z.object({
  kind: z.enum([
    'BOUNDED',
    'LESS_THAN',
    'LESS_THAN_OR_EQUAL',
    'GREATER_THAN',
    'GREATER_THAN_OR_EQUAL',
  ]),
  lowerBound: z.nullable(z.number()),
  lowerInclusive: z.boolean(),
  upperBound: z.nullable(z.number()),
  upperInclusive: z.boolean(),
});

export const analysisResultSchema = z.object({
  observationId: z.string().check(z.minLength(1)),
  canonicalConceptCode: z.nullable(z.string()),
  medicalName: z.nullable(z.string()),
  originalValue: z.union([z.string(), z.number(), z.null()]),
  originalUnit: z.nullable(z.string()),
  parsedNumericValue: z.nullable(z.number()),
  normalizedUnit: z.nullable(z.string()),
  originalReferenceRangeText: z.nullable(z.string()),
  parsedRangeBounds: z.nullable(parsedRangeBoundsSchema),
  comparisonStatus: comparisonStatusSchema,
  assessmentReason: z.string(),
  verificationStatus: verificationStatusSchema,
  valueSource: z.optional(
    z.enum(['USER_ENTERED', 'PDF_TEXT_EXTRACTED', 'OCR_EXTRACTED', 'UNKNOWN']),
  ),
  valueSourceLabel: z.optional(z.string()),
});
export type AnalysisResult = z.infer<typeof analysisResultSchema>;

export const verifiedSourceCitationSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  reviewStatus: z.enum(['PENDING_REVIEW', 'IN_REVIEW', 'APPROVED', 'NEEDS_REVISION', 'DEPRECATED']),
});
export type VerifiedSourceCitation = z.infer<typeof verifiedSourceCitationSchema>;

export const groundedExplanationSchema = z.object({
  observationId: z.string().check(z.minLength(1)),
  conceptCode: z.string(),
  medicalName: z.string(),
  simpleExplanation: z.string(),
  measurementMeaning: z.string(),
  comparisonStatus: comparisonStatusSchema,
  comparisonExplanation: z.string(),
  labResultStatement: z.optional(z.string()),
  interpretationNotice: z.optional(z.string()),
  professionalReviewNotice: z.optional(z.string()),
  limitations: z.array(z.string()),
  doctorQuestions: z.array(z.string()),
  chunkIds: z.array(z.string()),
  sourceIds: z.array(z.string()),
  sources: z.array(verifiedSourceCitationSchema),
  groundingStatus: z.enum([
    'GROUNDED_APPROVED_KNOWLEDGE',
    'AI_PLAIN_LANGUAGE',
    'FALLBACK_UNVERIFIED_KNOWLEDGE',
  ]),
  aiDisclaimer: z.optional(z.string()),
  promptVersion: z.string(),
});
export type GroundedExplanation = z.infer<typeof groundedExplanationSchema>;

export const createSessionDataSchema = z.object({
  sessionId: z.string(),
  accessToken: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  expiresAt: z.string(),
  observations: z.array(extractedObservationSchema),
  normalized: z.array(normalizedObservationSchema),
});
export type CreateSessionData = z.infer<typeof createSessionDataSchema>;

export const uploadPdfSessionDataSchema = z.extend(createSessionDataSchema, {
  totalPages: z.number(),
  skippedLinesCount: z.number(),
  warnings: z.array(z.string()),
  extractionMethod: z.optional(z.enum(['TEXT_LAYER', 'OCR'])),
  unmatchedLines: z._default(z.array(unmatchedLineSchema), []),
});
export type UploadPdfSessionData = z.infer<typeof uploadPdfSessionDataSchema>;

export const updatedSessionDataSchema = z.object({
  sessionId: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  expiresAt: z.string(),
  observations: z.array(extractedObservationSchema),
  normalized: z.array(normalizedObservationSchema),
});
export type UpdatedSessionData = z.infer<typeof updatedSessionDataSchema>;

export const analysisResponseDataSchema = z.object({
  sessionId: z.string(),
  results: z.array(analysisResultSchema),
});
export type AnalysisResponseData = z.infer<typeof analysisResponseDataSchema>;

export const explanationsResponseDataSchema = z.object({
  sessionId: z.string(),
  analysisResults: z.array(analysisResultSchema),
  explanations: z.array(groundedExplanationSchema),
});
export type ExplanationsResponseData = z.infer<typeof explanationsResponseDataSchema>;

export const deleteSessionDataSchema = z.object({
  deleted: z.literal(true),
  sessionId: z.string(),
});
export type DeleteSessionData = z.infer<typeof deleteSessionDataSchema>;

export const apiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.optional(z.array(z.object({ path: z.string(), message: z.string() }))),
    requestId: z.optional(z.string()),
  }),
});

export function createSuccessEnvelopeSchema<TOutput>(dataSchema: z.ZodMiniType<TOutput>) {
  return z.object({
    data: dataSchema,
    meta: z.object({
      requestId: z.string(),
    }),
  });
}

export interface ObservationDraftInput {
  readonly rawTestName: string;
  readonly rawValue: string;
  readonly rawUnit: string;
  readonly rawReferenceRange: string;
}

export interface SessionCredentials {
  readonly sessionId: string;
  readonly accessToken: string;
  readonly expiresAt: string;
}
