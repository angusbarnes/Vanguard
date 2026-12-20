import { describe, expect, it } from 'vitest';
import { encodePassword, verifyPassword } from './passwords';

describe('password storage', () => {
  it.each(['plain', 'scrypt'] as const)('round-trips with the %s scheme', async (scheme) => {
    const stored = await encodePassword('correct horse', scheme);
    expect(stored.startsWith(`${scheme}$`)).toBe(true);
    expect(await verifyPassword('correct horse', stored)).toBe(true);
    expect(await verifyPassword('wrong horse', stored)).toBe(false);
  });

  it('stores plain passwords readably (development only)', async () => {
    expect(await encodePassword('secret1', 'plain')).toBe('plain$secret1');
  });

  it('salts scrypt hashes', async () => {
    const a = await encodePassword('same', 'scrypt');
    const b = await encodePassword('same', 'scrypt');
    expect(a).not.toBe(b);
  });

  it('handles passwords containing the separator', async () => {
    const stored = await encodePassword('a$b$c', 'plain');
    expect(await verifyPassword('a$b$c', stored)).toBe(true);
  });

  it('rejects unknown or malformed stored values', async () => {
    expect(await verifyPassword('x', 'md5$abc')).toBe(false);
    expect(await verifyPassword('x', 'no-scheme')).toBe(false);
    expect(await verifyPassword('x', 'scrypt$onlysalt')).toBe(false);
  });
});
