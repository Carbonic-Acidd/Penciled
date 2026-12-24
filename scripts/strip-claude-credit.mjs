import { readFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const CREDIT = [
  /^\s*_?(🤖\s*)?Generated (by|with) \[Claude Code\]\([^)]*\)_?\s*$/i,
  /^\s*https:\/\/claude\.ai\/code\/session_\S+\s*$/,
  /^\s*Claude-Session:.*$/i,
  /^\s*Co-Authored-By:.*Claude.*$/i,
];

export function stripCredit(body) {
  const kept = body.split(/\r?\n/).filter((line) => !CREDIT.some((re) => re.test(line)));
  while (kept.length && /^\s*(---)?\s*$/.test(kept.at(-1))) kept.pop();
  return kept.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.stdout.write(stripCredit(readFileSync(0, 'utf8')));
}
