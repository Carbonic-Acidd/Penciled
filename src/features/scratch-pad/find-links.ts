import { withScheme } from '../../lib/with-scheme';

export type NoteLink = { href: string; label: string; start: number; end: number };

const COMMON_ENDINGS = new Set(['com', 'org', 'net', 'edu', 'gov', 'io', 'app', 'dev', 'ai', 'co', 'us', 'uk', 'ca', 'ly', 'info']);
const FILE_ENDINGS = new Set(['pdf', 'py', 'js', 'ts', 'md', 'txt', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'csv', 'png', 'jpg', 'jpeg', 'java', 'cpp', 'zip', 'json', 'html', 'css']);
const WORD = /(?:(?!,https?:)[^\s<>"“”«»—`])+/gi;
const LEAD = /^[([{'‘*_~,•–-]+/;
const NEVER = /^(javascript|data|vbscript|file|blob):/i;
const LABELLED_SCHEME = /^([^./\\?#@]*[:([{=,]|.*\]\()?(?=https?:\/\/)/i;
const EMAIL = /^[\p{L}\p{M}\p{N}._+-]+@(?:[\p{L}\p{M}\p{N}-]+\.)+\p{L}{2,}$/u;
const BARE = /^((?:[\p{L}\p{M}\p{N}-]+\.)+(\p{L}{2,}|xn--[a-z\d-]+))(:\d+)?([/?#].*)?$/iu;
const LONGEST_LABEL = 32;
const BRACKETS = ['()', '[]', '{}'];

const count = (text: string, char: string) => text.split(char).length - 1;

function trimEnd(word: string): string {
  const unopened = new Map(BRACKETS.map(([open, close]) => [close, count(word, close) - count(word, open)]));
  let end = word.length;
  for (; end > 0; end--) {
    const last = word[end - 1];
    const extra = unopened.get(last) ?? 0;
    if (extra > 0) unopened.set(last, extra - 1);
    else if (!/[.,;:!?'’…*]/.test(last)) break;
  }
  return word.slice(0, end);
}

function address(word: string): string | null {
  if (/^https?:\/\//i.test(word)) return word;
  const [to] = word.replace(/^mailto:/i, '').split('?');
  if (EMAIL.test(to)) return `mailto:${to}`;
  const bare = word.match(BARE);
  if (!bare) return null;
  const [, host, ending, , rest] = bare;
  const www = /^www\..+\./i.test(host);
  const path = rest?.startsWith('/') && ending === ending.toLowerCase() && !FILE_ENDINGS.has(ending);
  return www || path || COMMON_ENDINGS.has(ending) ? withScheme(word) : null;
}

function parse(href: string): URL | null {
  if (!URL.canParse(href)) return null;
  const url = new URL(href);
  if (url.protocol === 'mailto:') {
    const [local, domain] = url.pathname.split('@');
    const host = domain && parse(`https://${decodeURIComponent(domain)}`)?.hostname;
    return host ? new URL(`mailto:${local}@${host}`) : null;
  }
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname ? url : null;
}

const keepEnd = (name: string) => (name.length > LONGEST_LABEL ? `…${name.slice(1 - LONGEST_LABEL)}` : name);

const nameOf = (url: URL) => keepEnd(url.protocol === 'mailto:' ? decodeURIComponent(url.pathname) : url.host.replace(/^www\.(?=.+\.)/, ''));

function linkIn(match: RegExpMatchArray): NoteLink | null {
  const word = match[0].replace(LEAD, '');
  if (NEVER.test(word)) return null;
  const lead = match[0].length - word.length + (word.match(LABELLED_SCHEME)?.[0].length ?? 0);
  const raw = trimEnd(match[0].slice(lead));
  const href = address(raw);
  const url = href ? parse(href) : null;
  if (!url) return null;
  const start = match.index! + lead;
  return { href: url.href, label: nameOf(url), start, end: start + raw.length };
}

const pathOf = (href: string) => href.slice(href.indexOf('/', href.indexOf('//') + 2) + 1);

function sharedStart(paths: string[]): number {
  let n = 0;
  while (paths[0][n] !== undefined && paths.every((p) => p[n] === paths[0][n])) n++;
  return Math.max(paths[0].lastIndexOf('/', n - 1) + 1, paths[0].lastIndexOf('=', n - 1) + 1, n - 6);
}

function tellApart(link: NoteLink, all: NoteLink[]): NoteLink {
  const twins = all.filter((other) => other.label === link.label).map((other) => pathOf(other.href));
  const tail = twins.length > 1 ? pathOf(link.href).slice(sharedStart(twins)) : '';
  if (!tail) return link;
  const [first] = tail.split('/');
  return { ...link, label: `${link.label} …${first.length > 10 ? `${first.slice(0, 10)}…` : tail.slice(0, 12)}` };
}

export function findLinks(text: string): NoteLink[] {
  const found = [...text.matchAll(WORD)].map(linkIn).filter((link) => link !== null);
  const once = [...new Map(found.map((link) => [link.href, link])).values()];
  return once.map((link) => tellApart(link, once));
}
