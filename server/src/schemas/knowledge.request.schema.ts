import { z } from 'zod';

export const conceptCodeParamsSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{1,20}$/, 'Concept code must be 1 to 20 alphanumeric, _ or - characters'),
});

export const conceptLookupQuerySchema = z.object({
  q: z
    .string({ required_error: "Query parameter 'q' is required" })
    .trim()
    .min(1, "Query parameter 'q' cannot be blank")
    .max(100, "Query parameter 'q' must be at most 100 characters"),
});
