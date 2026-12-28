import { withScheme } from '../../lib/with-scheme';

export type NoteLink = { href: string; label: string; start: number; end: number; plain: boolean };

const PLAIN_MARK = '\u200c';

const COMMON_ENDINGS = new Set(['com', 'org', 'net', 'edu', 'gov', 'io', 'app', 'dev', 'ai', 'co', 'us', 'uk', 'ca', 'ly', 'info']);
const FILE_ENDINGS = new Set(['pdf', 'py', 'js', 'ts', 'md', 'txt', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'csv', 'png', 'jpg', 'jpeg', 'java', 'cpp', 'zip', 'json', 'html', 'css']);
const WORD = /(?:(?!,h\u200c?ttps?:)[^\s<>"“”«»—`])+/gi;
const LEAD = /^[([{'‘*_~,•–-]+/;
const NEVER = /^(javascript|data|vbscript|file|blob):/i;
const LABELLED_SCHEME = /^([^./\\?#@]*[:([{=,]|.*\]\()?(?=https?:\/\/)/i;
const EMAIL = /^[\p{L}\p{M}\p{N}._+-]+@(?:[\p{L}\p{M}\p{N}-]+\.)+\p{L}{2,}$/u;
const BARE = /^((?:[\p{L}\p{M}\p{N}-]+\.)+(\p{L}{2,}|xn--[a-z\d-]+))(:\d+)?([/?#].*)?$/iu;
const LONGEST_LABEL = 24;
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
  const typed = match[0].replaceAll(PLAIN_MARK, '');
  const marks = match[0].length - typed.length;
  const word = typed.replace(LEAD, '');
  if (NEVER.test(word)) return null;
  const lead = typed.length - word.length + (word.match(LABELLED_SCHEME)?.[0].length ?? 0);
  const raw = trimEnd(typed.slice(lead));
  const href = address(raw);
  const url = href ? parse(href) : null;
  if (!url) return null;
  const start = match.index! + lead;
  return { href: url.href, label: nameOf(url), start, end: start + raw.length + marks, plain: marks > 0 };
}

export const findLinks = (text: string): NoteLink[] => [...text.matchAll(WORD)].map(linkIn).filter((link) => link !== null);

export function togglePlain(text: string, { start, end, plain }: NoteLink): string {
  const link = text.slice(start, end);
  const [first] = link;
  const next = plain ? link.replaceAll(PLAIN_MARK, '') : first + PLAIN_MARK + link.slice(first.length);
  return text.slice(0, start) + next + text.slice(end);
}
