import { describe, expect, it } from 'vitest';
import { registerRequestSchema } from './auth';

describe('registerRequestSchema', () => {
  it('accepts a valid registration and trims the username', () => {
    const result = registerRequestSchema.parse({ username: '  Commander_1 ', password: 'secret1' });
    expect(result.username).toBe('Commander_1');
  });

  it.each([
    ['ab', 'too short'],
    ['a'.repeat(25), 'too long'],
    ['bad name', 'contains a space'],
    ['émile', 'non-ascii'],
  ])('rejects username %j (%s)', (username) => {
    expect(registerRequestSchema.safeParse({ username, password: 'secret1' }).success).toBe(false);
  });

  it('rejects short passwords', () => {
    expect(registerRequestSchema.safeParse({ username: 'valid', password: '123' }).success).toBe(
      false,
    );
  });
});
