import { z } from 'zod';

const rawValueSchema = z.union([
  z.string().trim().max(64, 'Observed value text must be at most 64 characters'),
  z.number(),
  z.null(),
]);

export const extractedObservationInputSchema = z
  .object({
    rawTestName: z.string().trim().min(1, 'rawTestName is required').max(120),
    rawValue: rawValueSchema,
    rawUnit: z.string().trim().max(40).nullable().optional(),
    rawReferenceRange: z.string().trim().max(80).nullable().optional(),
    verificationStatus: z.enum(['UNVERIFIED', 'CONFIRMED', 'CORRECTED', 'REJECTED']).optional(),
  })
  .strict();

export const createReportSessionBodySchema = z
  .object({
    observations: z
      .array(extractedObservationInputSchema)
      .min(1, 'At least one observation is required')
      .max(30, 'At most 30 observations are allowed per report session'),
  })
  .strict();

export const sessionParamsSchema = z.object({
  sessionId: z.string().uuid('sessionId must be a valid UUID'),
});

export const observationParamsSchema = z.object({
  sessionId: z.string().uuid('sessionId must be a valid UUID'),
  observationId: z.string().uuid('observationId must be a valid UUID'),
});

export const confirmObservationBodySchema = z
  .object({
    rawTestName: z.string().trim().min(1).max(120).optional(),
    rawValue: rawValueSchema.optional(),
    rawUnit: z.string().trim().max(40).nullable().optional(),
    rawReferenceRange: z.string().trim().max(80).nullable().optional(),
    verificationStatus: z.enum(['CONFIRMED', 'CORRECTED', 'REJECTED']),
  })
  .strict();

export const addManualObservationBodySchema = extractedObservationInputSchema;

export const parseTextReportBodySchema = z
  .object({
    reportText: z
      .string({ required_error: 'reportText is required' })
      .trim()
      .min(1, 'reportText cannot be blank')
      .max(50000, 'reportText exceeds maximum allowed length of 50000 characters'),
  })
  .strict();
