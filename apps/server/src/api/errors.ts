import type { FastifyError, FastifyInstance } from 'fastify';
import type { ZodType } from 'zod';
import type { ApiError } from '@vanguard/shared';

/**
 * An expected, client-facing failure (bad input, not allowed, conflict...).
 * Anything else that is thrown is treated as an internal error and its
 * details are not leaked to the client.
 */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly fields?: Record<string, string>,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** Validates `input` with a Zod schema, converting failures into a 400 AppError. */
export function parseInput<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;

  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  throw new AppError(400, 'VALIDATION_FAILED', 'The request is invalid.', fields);
}

export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      const body: ApiError = {
        error: {
          code: error.code,
          message: error.message,
          ...(error.fields && { fields: error.fields }),
          ...(error.details !== undefined && { details: error.details }),
        },
      };
      return reply.status(error.statusCode).send(body);
    }

    // Fastify's own client errors (malformed JSON, payload too large, ...).
    if (error.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      const body: ApiError = {
        error: { code: error.code ?? 'BAD_REQUEST', message: error.message },
      };
      return reply.status(error.statusCode).send(body);
    }

    request.log.error({ err: error }, 'Unhandled error');
    const body: ApiError = { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.' } };
    return reply.status(500).send(body);
  });

  app.setNotFoundHandler((request, reply) => {
    const body: ApiError = {
      error: { code: 'NOT_FOUND', message: `No route for ${request.method} ${request.url}` },
    };
    return reply.status(404).send(body);
  });
}
