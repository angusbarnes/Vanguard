import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

/**
 * Password storage.
 *
 * Stored values are self-describing: `<scheme>$<data>`. New passwords are
 * written with the configured scheme; verification reads the scheme from the
 * stored value, so existing accounts keep working when the scheme changes.
 *
 * - `plain`: the password itself. Requested for development/testing so test
 *   accounts are easy to inspect. NOT acceptable for the public alpha.
 * - `scrypt`: salted scrypt (Node built-in, no native dependencies).
 */
export type PasswordScheme = 'plain' | 'scrypt';

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_BYTES = 16;

export async function encodePassword(password: string, scheme: PasswordScheme): Promise<string> {
  switch (scheme) {
    case 'plain':
      return `plain$${password}`;
    case 'scrypt': {
      const salt = randomBytes(SCRYPT_SALT_BYTES);
      const hash = await scrypt(password, salt, SCRYPT_KEY_LENGTH);
      return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
    }
  }
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const separator = stored.indexOf('$');
  if (separator === -1) return false;
  const scheme = stored.slice(0, separator);
  const data = stored.slice(separator + 1);

  switch (scheme) {
    case 'plain':
      return constantTimeEquals(Buffer.from(password), Buffer.from(data));
    case 'scrypt': {
      const [saltB64, hashB64] = data.split('$');
      if (!saltB64 || !hashB64) return false;
      const expected = Buffer.from(hashB64, 'base64');
      const actual = await scrypt(password, Buffer.from(saltB64, 'base64'), expected.length);
      return constantTimeEquals(actual, expected);
    }
    default:
      return false;
  }
}

function constantTimeEquals(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}
