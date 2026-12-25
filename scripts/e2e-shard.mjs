import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';

export const WORKERS = 3;
const SECONDS = new URL('../tests/e2e/seconds.json', import.meta.url);
const PLAYWRIGHT = fileURLToPath(new URL('./playwright.mjs', import.meta.url));
const TEST = /\[(\w+)\] › (?:tests\/e2e\/)?([\w./-]+\.spec\.ts):\d+:\d+ › /;

const mean = (all) => all.reduce((sum, n) => sum + n, 0) / all.length;

export function testFiles(listing) {
  const files = listing.split('\n').map((line) => line.match(TEST)).filter(Boolean).map((m) => `${m[1]} ${m[2]}`);
  const total = Number(listing.match(/^Total: (\d+) tests?/m)?.[1]);
  if (!files.length || files.length !== total) throw new Error(`Read ${files.length} tests from a list of ${total}`);
  return files;
}

export function costs(files, seconds) {
  const known = Object.values(seconds).sort((a, b) => a - b);
  const unknown = known[known.length >> 1];
  return files.map((file) => seconds[file] ?? unknown);
}

function fill(costs, limit) {
  const sizes = [];
  let workers = [];
  for (const cost of costs) {
    const next = workers.indexOf(Math.min(...workers));
    if (!sizes.length || workers[next] + cost > limit) {
      sizes.push(0);
      workers = Array(WORKERS).fill(0);
      workers[0] = cost;
    } else workers[next] += cost;
    sizes[sizes.length - 1]++;
  }
  return sizes;
}

export function shardSizes(costs, shards) {
  let [low, high] = [0, costs.reduce((sum, n) => sum + n, 0) + 1];
  while (high - low > 0.01) {
    const limit = (low + high) / 2;
    if (fill(costs, limit).length <= shards) high = limit;
    else low = limit;
  }
  const sizes = fill(costs, high);
  return [...sizes, ...Array(shards - sizes.length).fill(0)];
}

export function secondsPerTest(log) {
  const times = {};
  for (const line of log.split('\n')) {
    const test = line.match(TEST);
    const time = line.match(/\(([\d.]+)(ms|s|m)\)\s*$/);
    if (!test || !/ (✓|-) /.test(line)) continue;
    (times[`${test[1]} ${test[2]}`] ??= []).push(time ? time[1] * { ms: 0.001, s: 1, m: 60 }[time[2]] : 0);
  }
  return Object.fromEntries(Object.entries(times).sort().map(([file, all]) => [file, Math.round((mean(all) + 0.2) * 10) / 10]));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [shard, ...logs] = process.argv.slice(2);
  if (shard === 'record') {
    writeFileSync(SECONDS, `${JSON.stringify(secondsPerTest(logs.map((f) => readFileSync(f, 'utf8')).join('\n')), null, 2)}\n`);
    process.exit(0);
  }
  const listed = spawnSync(process.execPath, [PLAYWRIGHT, 'test', '--list', '--reporter=list'], { encoding: 'utf8' });
  if (listed.status) throw new Error(listed.stdout + listed.stderr);
  const sizes = shardSizes(costs(testFiles(listed.stdout), JSON.parse(readFileSync(SECONDS, 'utf8'))), Number(shard.split('/')[1]));
  process.stdout.write(`Tests per shard: ${sizes.join(', ')}\n`);
  const { status } = spawnSync(process.execPath, [PLAYWRIGHT, 'test', `--workers=${WORKERS}`, `--shard=${shard}`], {
    stdio: 'inherit',
    env: { ...process.env, PWTEST_SHARD_WEIGHTS: sizes.join(':') },
  });
  process.exit(status ?? 1);
}
