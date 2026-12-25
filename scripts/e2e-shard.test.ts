import { execFile } from 'node:child_process';
import process from 'node:process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script, no type declarations
import { costs, secondsPerTest, shardSizes, testFiles } from './e2e-shard.mjs';
import seconds from '../tests/e2e/seconds.json';

const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);

async function list(...env: [shard: string, sizes: number[]] | []): Promise<string> {
  const [shard, sizes] = env;
  const { stdout } = await promisify(execFile)(process.execPath, ['scripts/playwright.mjs', 'test', '--list', ...(shard ? [`--shard=${shard}`] : [])], {
    env: { SUPABASE_URL: 'http://127.0.0.1:54321', SUPABASE_SERVICE_ROLE_KEY: 'unused', ...process.env, ...(sizes ? { PWTEST_SHARD_WEIGHTS: sizes.join(':') } : {}) },
  });
  return stdout;
}
const testsIn = (listing: string) => listing.split('\n').filter((line) => line.includes(' › '));

describe('splitting the browser tests across CI jobs', () => {
  it('runs every test in exactly one job', async () => {
    const all = await list();
    const sizes: number[] = shardSizes(costs(testFiles(all), seconds), 5);
    const jobs = await Promise.all(sizes.map((_, i) => list(`${i + 1}/5`, sizes)));
    expect(jobs.map((job) => testsIn(job).length)).toEqual(sizes);
    expect(jobs.flatMap(testsIn)).toEqual(testsIn(all));
  }, 60_000);

  it('gives a job with one slow test fewer of the others', () => {
    const files = [...Array(60).fill('mobile quick.spec.ts'), 'mobile slow.spec.ts', ...Array(60).fill('desktop quick.spec.ts')];
    const sizes = shardSizes(costs(files, { 'mobile quick.spec.ts': 1, 'desktop quick.spec.ts': 1, 'mobile slow.spec.ts': 20 }), 4);
    expect(sum(sizes)).toBe(files.length);
    expect(Math.min(...sizes)).toBeLessThan(files.length / 4 - 4);
  });

  it('counts a file it has no times for as the median one, and keeps all its tests', () => {
    expect(costs(['mobile a.spec.ts', 'mobile new.spec.ts'], { 'mobile a.spec.ts': 1, 'desktop a.spec.ts': 2, 'mobile slow.spec.ts': 20 })).toEqual([1, 2]);
    expect(sum(shardSizes(costs(Array(37).fill('mobile new.spec.ts'), seconds), 5))).toBe(37);
    expect(shardSizes([1, 1], 4)).toHaveLength(4);
  });

  it('refuses a test list it can’t read in full', () => {
    expect(() => testFiles('  [mobile] › a.spec.ts:1:1 › one\n  [mobile] › a.spec.js:9:1 › two\nTotal: 2 tests in 2 files')).toThrow('Read 1 tests from a list of 2');
  });

  it('averages the times in a CI log', () => {
    expect(secondsPerTest([
      '2026-12-25T18:00:00.1Z   ✓  1 [mobile] › tests/e2e/a.spec.ts:1:1 › one (1.0s)',
      '2026-12-25T18:00:00.1Z   ✓  2 [mobile] › tests/e2e/a.spec.ts:9:1 › two (600ms)',
      '2026-12-25T18:00:00.1Z   -  3 [desktop] › tests/e2e/a.spec.ts:9:1 › two',
    ].join('\n'))).toEqual({ 'mobile a.spec.ts': 1, 'desktop a.spec.ts': 0.2 });
  });
});
