import { defineConfig } from 'vitest/config';

/**
 * Two test projects:
 * - unit: pure tests colocated with source (`*.test.ts`); no database needed.
 * - integration: tests in tests/integration that run against the real
 *   PostgreSQL test database (spec 24.2). They run serially because they share
 *   one database.
 */
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['apps/*/src/**/*.test.{ts,tsx}', 'packages/*/src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          globalSetup: ['tests/integration/global-setup.ts'],
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
