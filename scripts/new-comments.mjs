import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const DIRS = ['src', 'server', 'shared', 'api', 'tests'];
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|css)$/;
const COMMENT = /(^|[\s{(;,])(\/\/|\/\*)/;
const DIRECTIVE = /eslint-disable|@ts-expect-error/;

const LINE_COMMENT = /^\s*\/\//;

const leavesOpen = (text) => {
  const at = LINE_COMMENT.test(text) ? -1 : text.lastIndexOf('/*');
  return at >= 0 && !text.includes('*/', at + 2);
};

function commentsIn(lines) {
  const comments = [];
  for (let i = 0; i < lines.length; i++) {
    if (!COMMENT.test(lines[i].text)) continue;
    const start = i;
    let open = leavesOpen(lines[i].text);
    while (open && i + 1 < lines.length) {
      i += 1;
      open = !lines[i].text.includes('*/') || leavesOpen(lines[i].text);
    }
    while (!open && i + 1 < lines.length && LINE_COMMENT.test(lines[i + 1].text)) i += 1;
    const own = lines.slice(start, i + 1);
    comments.push({ lines: own, whole: !open && own.every((l) => l.changed) });
  }
  return comments;
}

function sides(diff) {
  const [removed, added] = [[], []];
  let [before, after] = [null, null];
  const put = (hunk, line) => hunk?.lines.push({ text: line.slice(1), changed: line[0] !== ' ' });
  const open = (list, file) => {
    if (!file) return null;
    list.push({ file, lines: [] });
    return list.at(-1);
  };
  const codeFile = (line, prefix) => (line.startsWith(prefix) && CODE_FILE.test(line) ? line.slice(prefix.length) : null);
  const lines = diff.split('\n');
  lines.forEach((line, i) => {
    if (line.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) before = open(removed, codeFile(line, '--- a/'));
    else if (line.startsWith('+++ ')) {
      if (!lines[i - 1]?.startsWith('--- ')) before = null;
      after = open(added, codeFile(line, '+++ b/'));
    } else if (line.startsWith('@@')) {
      before = open(removed, before?.file);
      after = open(added, after?.file);
    } else {
      if (line[0] === '-' || line[0] === ' ') put(before, line);
      if (line[0] === '+' || line[0] === ' ') put(after, line);
    }
  });
  const withComments = (hunks) => hunks.flatMap(({ file, lines: own }) => commentsIn(own).map((c) => ({ ...c, file, key: `${path.extname(file)}\n${c.lines.map((l) => l.text).join('\n')}` })));
  return { removed: withComments(removed), added: withComments(added) };
}

export function newComments(diff) {
  const { removed, added } = sides(diff);
  const moved = new Map();
  for (const { whole, key } of removed) if (whole) moved.set(key, (moved.get(key) ?? 0) + 1);
  return added.flatMap(({ whole, key, file, lines }) => {
    const left = whole ? (moved.get(key) ?? 0) : 0;
    if (left) {
      moved.set(key, left - 1);
      return [];
    }
    return lines.filter((l) => l.changed && COMMENT.test(l.text) && !DIRECTIVE.test(l.text)).map((l) => `${file}: ${l.text.trim()}`);
  });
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
    git('diff', '-U1000000', base(), '--', ...DIRS),
    ...untracked.map((f) => `+++ b/${f}\n${readFileSync(f, 'utf8').split('\n').map((l) => `+${l}`).join('\n')}`),
  ].join('\n');
  const found = newComments(diff);
  if (found.length) {
    process.stderr.write(`New comments (write none; only eslint-disable and @ts-expect-error lines are allowed):\n${found.map((l) => `  ${l}\n`).join('')}`);
    process.exit(1);
  }
}
