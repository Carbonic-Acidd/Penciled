import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const FILES = [
  '.node-version', 'package.json', 'package-lock.json', '.github/actions/setup/action.yml',
  'scripts/ci-setup.sh', 'scripts/check.sh', 'scripts/playwright.mjs', 'supabase',
];
const MIGRATION = 'supabase/migrations/20261215202410_init_schema.sql';
const HEALTHY = ['auth', 'db', 'kong', 'realtime', 'storage'].map((name) => `supabase_${name}_penciled Up 2 seconds (healthy)`);
const REST = 'supabase_rest_penciled Up 2 seconds';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ci-setup-'));
  for (const file of FILES) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    cpSync(file, join(dir, file), { recursive: true, filter: (path) => !/^\.(temp|branches)$/.test(basename(path)) });
  }
  symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'junction');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (script: string, env: Record<string, string> = {}) =>
  spawnSync('bash', ['-c', script], { cwd: dir, encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: '.', GITHUB_OUTPUT: 'output', ...env } });

function keys() {
  writeFileSync(join(dir, 'output'), '');
  const { status, stderr } = run('docker() { echo 28.0.4; }; export -f docker; bash scripts/ci-setup.sh keys');
  expect(stderr).toBe('');
  expect(status).toBe(0);
  const [database, modules] = readFileSync(join(dir, 'output'), 'utf8').trim().split('\n');
  return { database, modules };
}

const edit = (file: string, from: string, to: string) => {
  const text = readFileSync(join(dir, file), 'utf8');
  expect(text).toContain(from);
  writeFileSync(join(dir, file), text.replace(from, to));
};

describe('cache keys', () => {
  it.each([
    ['a migration is added', () => writeFileSync(join(dir, 'supabase/migrations/20991231000000_new.sql'), 'select 1;')],
    ['a migration is edited', () => appendFileSync(join(dir, MIGRATION), 'select 1;')],
    ['a migration is renamed', () => renameSync(join(dir, MIGRATION), join(dir, MIGRATION.replace('202410', '202411')))],
    ['the config changes', () => edit('supabase/config.jsonc', '"max_rows": 1000', '"max_rows": 7')],
  ])('rebuild only the database when %s', (_, change) => {
    const before = keys();
    change();
    const after = keys();
    expect(after.database).not.toBe(before.database);
    expect(after.modules).toBe(before.modules);
  });

  it.each([
    ['the lockfile', () => appendFileSync(join(dir, 'package-lock.json'), '\n')],
    ['package.json', () => appendFileSync(join(dir, 'package.json'), '\n')],
    ['the Node version', () => writeFileSync(join(dir, '.node-version'), '24\n')],
  ])('reinstall only the packages when %s changes', (_, change) => {
    const before = keys();
    change();
    const after = keys();
    expect(after.modules).not.toBe(before.modules);
    expect(after.database).toBe(before.database);
  });

  it('keep both caches when only the seed changes, because every run applies it', () => {
    const before = keys();
    appendFileSync(join(dir, 'supabase/seed.sql'), 'select 1;');
    expect(keys()).toEqual(before);
  });
});

describe('seeding', () => {
  const check = () => run('source scripts/ci-setup.sh; only_known_seed');

  it('accepts the seed file CI applies', () => {
    expect(check()).toMatchObject({ status: 0, stderr: '' });
  });

  it.each([
    ['another seed file', '["./seed.sql"]', '["./seed.sql", "./more.sql"]'],
    ['a different seed file', '["./seed.sql"]', '["./other.sql"]'],
    ['seeding switched off', '"enabled": true,\n      // Specifies an ordered list of seed files', '"enabled": false,\n      // Specifies an ordered list of seed files'],
  ])('fails for %s', (_, from, to) => {
    edit('supabase/config.jsonc', from, to);
    const { status, stderr } = check();
    expect(status).toBe(1);
    expect(stderr).toContain('scripts/ci-setup.sh');
  });
});

describe('a restored database', () => {
  const healthy = (states: string[], down = 'none') =>
    run('source scripts/ci-setup.sh; docker() { echo "$STATES"; }; curl() { [[ "$*" != *"$DOWN"* ]]; }; all_healthy', { STATES: states.join('\n'), DOWN: down }).status === 0;

  it('is ready when every service is up and answering', () => {
    expect(healthy([...HEALTHY, REST])).toBe(true);
  });

  it('is not ready while a service is missing, starting or not answering', () => {
    expect(healthy(HEALTHY)).toBe(false);
    expect(healthy([...HEALTHY.slice(1), REST])).toBe(false);
    expect(healthy([...HEALTHY.slice(1), REST, 'supabase_auth_penciled Up 1 second (health: starting)'])).toBe(false);
    expect(healthy([...HEALTHY, REST], 'rest-admin/v1/ready')).toBe(false);
    expect(healthy([...HEALTHY, REST], 'auth/v1/health')).toBe(false);
  });
});
