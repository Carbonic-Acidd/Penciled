import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

const installedPackages = readFileSync(new URL('../.package-lock.json', import.meta.resolve('eslint/package.json')));

export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'node_modules', 'shared/database.types.ts', 'playwright-report', 'test-results', 'supabase', '.claude', '.worktrees'] },
  { settings: { installedPackages: createHash('sha256').update(installedPackages).digest('hex') } },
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
    files: ['scripts/{write-env,playwright,migrate,migrate-production,reset-local,write-types,import-supabase,reset-password}.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['api/**/*.ts', 'server/**/*.ts', 'shared/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ regex: '^\\.{1,2}/(?!.*\\.js$)', message: 'Relative imports in api/, server/ and shared/ must end in .js (Vercel runs them with Node ESM).' }] }],
    },
  },
  {
    files: ['src/features/**/*.{ts,tsx}'],
    rules: {
      // Feature folders are flat, so any "../x" (single level up) or "features/" import crosses features.
      'no-restricted-imports': ['error', { patterns: [{ regex: '^\\.\\./[^.]|/features/', message: 'Features must not import from other features.' }] }],
    },
  },
);
