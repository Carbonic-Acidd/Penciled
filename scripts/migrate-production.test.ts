import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script, no type declarations
import { pendingMigrations } from './migrate.mjs';
// @ts-expect-error plain .mjs script, no type declarations
import { productionUrls } from './migrate-production.mjs';

const admin = 'postgresql://neondb_owner:a@direct.example/neondb';
const app = 'postgresql://penciled_app:b@pooled.example/neondb';
const production = { VERCEL_ENV: 'production', MIGRATE_DATABASE_URL: admin, DATABASE_URL: app };

describe('productionUrls', () => {
  it('skips outside a Vercel production build', () => {
    expect(productionUrls({})).toBeNull();
    expect(productionUrls({ ...production, VERCEL_ENV: 'preview' })).toBeNull();
  });

  it('gives both connections on a production build', () => {
    expect(productionUrls(production)).toEqual({ admin, app });
  });

  it('fails the production build when a database URL is missing', () => {
    expect(() => productionUrls({ ...production, MIGRATE_DATABASE_URL: undefined })).toThrow(/MIGRATE_DATABASE_URL/);
    expect(() => productionUrls({ ...production, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });

  it('fails when the app would run as the owner, who can read everyone’s rows', () => {
    expect(() => productionUrls({ ...production, DATABASE_URL: admin })).toThrow(/penciled_app/);
  });
});

describe('pendingMigrations', () => {
  it('runs the new ones in order and refuses to go on when an applied one is gone', () => {
    expect(pendingMigrations(['0003_c.sql', 'notes.md', '0002_b.sql', '0001_a.sql'], ['0001_a.sql'])).toEqual(['0002_b.sql', '0003_c.sql']);
    expect(() => pendingMigrations(['0002_b.sql'], ['0001_a.sql'])).toThrow(/0001_a/);
  });
});
