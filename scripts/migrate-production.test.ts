import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs build script, no type declarations
import { migrateArgs } from './migrate-production.mjs';

describe('migrateArgs', () => {
  it('skips outside a Vercel production build', () => {
    expect(migrateArgs({})).toBeNull();
    expect(migrateArgs({ VERCEL_ENV: 'preview', SUPABASE_DB_URL: 'postgres://x' })).toBeNull();
  });

  it('pushes migrations, without seed data, on a production build', () => {
    const args = migrateArgs({ VERCEL_ENV: 'production', SUPABASE_DB_URL: 'postgres://x' });
    expect(args).toEqual(['supabase', 'db', 'push', '--remote=postgres://x', '--yes']);
    expect(args).not.toContain('--include-seed');
  });

  it('fails the production build when the database URL is missing', () => {
    expect(() => migrateArgs({ VERCEL_ENV: 'production' })).toThrow(/SUPABASE_DB_URL/);
  });
});
