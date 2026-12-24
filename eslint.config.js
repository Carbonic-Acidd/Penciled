import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'node_modules', 'shared/database.types.ts', 'playwright-report', 'test-results', 'supabase', '.claude', '.worktrees'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // Pages load data with fetch-in-useEffect (no query library), which this rule flags.
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    // Node scripts: npm run env:local and the Playwright wrapper.
    files: ['scripts/write-env.mjs', 'scripts/playwright.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['api/**/*.ts', 'server/**/*.ts', 'shared/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ regex: '^\\.{1,2}/(?!.*\\.js$)', message: 'Relative imports in api/, server/ and shared/ must end in .js (Vercel runs them with Node ESM).' }] }],
    },
  },
  {
    // Features never import from each other (CLAUDE.md layout rule).
    files: ['src/features/**/*.{ts,tsx}'],
    rules: {
      // Feature folders are flat, so any "../x" (single level up) or "features/" import crosses features.
      'no-restricted-imports': ['error', { patterns: [{ regex: '^\\.\\./[^.]|/features/', message: 'Features must not import from other features.' }] }],
    },
  },
);
