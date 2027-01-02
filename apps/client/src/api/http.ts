import { apiErrorSchema } from '@vanguard/shared';

/** An error response from the API, carrying the server's code and per-field messages. */
export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fields: Record<string, string> = {},
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/**
 * Minimal JSON fetch wrapper. Requests are same-origin (Vite proxies /api in
 * development), so the httpOnly session cookie is sent automatically.
 */
export async function apiRequest<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiRequestError(0, 'NETWORK_ERROR', 'Cannot reach the server.');
  }

  if (response.status === 204) return undefined as T;

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = apiErrorSchema.safeParse(payload);
    if (parsed.success) {
      const { code, message, fields, details } = parsed.data.error;
      throw new ApiRequestError(response.status, code, message, fields, details);
    }
    throw new ApiRequestError(
      response.status,
      'UNKNOWN_ERROR',
      `Request failed (${response.status}).`,
    );
  }
  return payload as T;
}
