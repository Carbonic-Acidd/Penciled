import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const DIRS = ['src', 'server', 'shared', 'api', 'tests'];
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|css)$/;
const COMMENT = /(^|[\s{(;,])(\/\/|\/\*)/;
const DIRECTIVE = /eslint-disable|@ts-expect-error/;

export function newComments(diff) {
  const lines = diff.split('\n');
  const moved = new Map();
  let fromCode = false;
  for (const line of lines) {
    if (line.startsWith('--- ')) fromCode = line.startsWith('--- a/') && CODE_FILE.test(line);
    else if (fromCode && line.startsWith('-') && COMMENT.test(line.slice(1))) moved.set(line.slice(1), (moved.get(line.slice(1)) ?? 0) + 1);
  }
  const isMove = (text) => {
    const left = moved.get(text) ?? 0;
    if (left) moved.set(text, left - 1);
    return left > 0;
  };
  const found = [];
  let file = null;
  for (const line of lines) {
    if (line.startsWith('+++ ')) file = line.startsWith('+++ b/') && CODE_FILE.test(line) ? line.slice(6) : null;
    else if (file && line.startsWith('+') && COMMENT.test(line.slice(1)) && !DIRECTIVE.test(line) && !isMove(line.slice(1))) found.push(`${file}: ${line.slice(1).trim()}`);
  }
  return found;
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });

function base() {
  try {
    git('rev-parse', '-q', '--verify', 'origin/main');
  } catch {
    git('fetch', '-q', '--depth=1', 'origin', 'main:refs/remotes/origin/main');
  }
  try {
    return git('merge-base', 'origin/main', 'HEAD').trim();
  } catch {
    return 'origin/main';
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const untracked = git('ls-files', '--others', '--exclude-standard', '--', ...DIRS).split('\n').filter(Boolean);
  const diff = [
    git('diff', '-U0', base(), '--', ...DIRS),
    ...untracked.map((f) => `+++ b/${f}\n${readFileSync(f, 'utf8').split('\n').map((l) => `+${l}`).join('\n')}`),
  ].join('\n');
  const found = newComments(diff);
  if (found.length) {
    process.stderr.write(`New comments (write none; only eslint-disable and @ts-expect-error lines are allowed):\n${found.map((l) => `  ${l}\n`).join('')}`);
    process.exit(1);
  }
}
