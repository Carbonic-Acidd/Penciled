import process from 'node:process';
import { pathToFileURL } from 'node:url';

const TYPES = ['feat', 'fix', 'refactor', 'perf', 'test', 'docs', 'chore'];
const BRANCH = new RegExp(`^(${TYPES.join('|')})/[a-z0-9]+(-[a-z0-9]+){0,4}$`);
const TITLE = new RegExp(`^(${TYPES.join('|')})\\([a-z0-9-]+\\): (.+)$`);
const VAGUE = /\b(update|updates|changes|misc|wip|final)\b/i;
const MAX_TITLE = 60;

export function nameProblems({ branch, title }) {
  const problems = [];
  if (!BRANCH.test(branch)) {
    problems.push(`Branch "${branch}" should be <type>/<area>-<what-changed>: lowercase kebab-case, at most 5 words after the slash, type one of ${TYPES.join(', ')}.`);
  }
  const what = title.match(TITLE)?.[2];
  if (!what) problems.push(`Title "${title}" should be <type>(<area>): <what changed>, type one of ${TYPES.join(', ')}.`);
  else if (/[A-Z]/.test(what)) problems.push(`Title "${title}" should be lowercase after the colon.`);
  if (title.length > MAX_TITLE) problems.push(`Title is ${title.length} characters; keep it to ${MAX_TITLE}.`);
  if (what && VAGUE.test(what)) problems.push(`Title "${title}" should say what changed, not "${what.match(VAGUE)[0]}".`);
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = nameProblems({ branch: process.env.BRANCH ?? '', title: process.env.TITLE ?? '' });
  if (problems.length) {
    process.stderr.write(`Rename by "Branch and PR names" in CLAUDE.md:\n${problems.map((p) => `  ${p}\n`).join('')}`);
    process.exit(1);
  }
}
