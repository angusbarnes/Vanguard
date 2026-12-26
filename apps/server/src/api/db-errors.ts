/** Postgres error code for unique constraint violations. */
const UNIQUE_VIOLATION = '23505';

/**
 * Whether an error is a unique constraint violation, optionally of one
 * specific constraint. Drizzle wraps driver errors, so the postgres-js error
 * is somewhere on the `cause` chain.
 */
export function isUniqueViolation(error: unknown, constraint?: string): boolean {
  for (let e: unknown = error; e && typeof e === 'object'; e = (e as { cause?: unknown }).cause) {
    const { code, constraint_name } = e as { code?: unknown; constraint_name?: unknown };
    if (code === UNIQUE_VIOLATION) return !constraint || constraint_name === constraint;
  }
  return false;
}
