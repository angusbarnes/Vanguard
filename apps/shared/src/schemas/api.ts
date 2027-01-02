import { z } from 'zod';

/** Standard error body returned by every API route. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    /** Per-field validation messages, when the error is a validation failure. */
    fields: z.record(z.string(), z.string()).optional(),
    /** What a particular refusal carries, by its code. */
    details: z.unknown().optional(),
  }),
});

export type ApiError = z.infer<typeof apiErrorSchema>;

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  database: z.enum(['ok', 'unavailable']),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
