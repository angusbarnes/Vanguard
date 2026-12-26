import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/coverage/**', 'packages/db/migrations/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // Architecture rule (CLAUDE.md / spec 3.3): the game engine holds pure game
    // rules and must not depend on presentation, transport or persistence code.
    files: ['packages/game-engine/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                'phaser',
                'react',
                'react-dom',
                'fastify',
                '@fastify/*',
                'socket.io',
                'socket.io-client',
                'drizzle-orm',
                'drizzle-orm/*',
                'postgres',
                '@vanguard/db',
                '@vanguard/server',
                '@vanguard/client',
              ],
              message: 'game-engine must stay free of UI, HTTP and database dependencies.',
            },
          ],
        },
      ],
      // Rules use game-clock time, never the wall clock.
      'no-restricted-properties': [
        'error',
        {
          object: 'Date',
          property: 'now',
          message: 'Use game-clock time passed in by the caller, never Date.now().',
        },
      ],
    },
  },
  {
    // Server modules that apply game rules get real time from the injected
    // WallClock and work in game time (spec 5).
    files: ['apps/server/src/{assets,buildings,scheduler,clock,world}/**/*.ts'],
    ignores: ['apps/server/src/clock/wall-clock.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "CallExpression[callee.object.name='Date'][callee.property.name='now'], NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Use getGameTime() for rules, or ctx.wallClock for real time.',
        },
      ],
    },
  },
  {
    files: ['apps/client/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  prettier,
);
