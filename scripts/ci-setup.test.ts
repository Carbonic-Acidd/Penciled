import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const FILES = ['.node-version', 'package.json', 'package-lock.json', '.github/actions/setup/action.yml', 'scripts/ci-setup.sh', 'scripts/playwright.mjs', 'db'];

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ci-setup-'));
  for (const file of FILES) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    cpSync(file, join(dir, file), { recursive: true });
  }
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function key() {
  writeFileSync(join(dir, 'output'), '');
  const { status, stderr } = spawnSync('bash', ['scripts/ci-setup.sh', 'key'], { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_OUTPUT: 'output' } });
  expect(stderr).toBe('');
  expect(status).toBe(0);
  return readFileSync(join(dir, 'output'), 'utf8').trim();
}

describe('the cached packages and browser', () => {
  it.each([
    ['the lockfile', () => appendFileSync(join(dir, 'package-lock.json'), '\n')],
    ['package.json', () => appendFileSync(join(dir, 'package.json'), '\n')],
    ['the Node version', () => writeFileSync(join(dir, '.node-version'), '24\n')],
  ])('are installed again when %s changes', (_, change) => {
    const before = key();
    change();
    expect(key()).not.toBe(before);
  });

  it('stay when only the database changes, because every run migrates and seeds it', () => {
    const before = key();
    appendFileSync(join(dir, 'db/seed.sql'), 'select 1;');
    expect(key()).toBe(before);
  });
});
