import { z } from 'zod';
import { DEFAULT_DATABASE_URL } from '@vanguard/db';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url().default(DEFAULT_DATABASE_URL),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  PASSWORD_SCHEME: z.enum(['plain', 'scrypt']).default('plain'),
  COOKIE_SECURE: booleanString.default(false),
  /** Key of the world this server hosts (spec 18.2: one world in the MVP). */
  WORLD_KEY: z.string().default('alpha-world'),
});

export type ServerConfig = z.infer<typeof configSchema>;

/** Reads and validates configuration from environment variables. Fails fast on bad values. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid server configuration: ${details}`);
  }
  return result.data;
}
