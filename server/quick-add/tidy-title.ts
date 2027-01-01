import { startsWithAdd } from '../../shared/quick-add.js';

const PHRASE = /\b(?:on|to|in|into|onto)\s+(?:my|the)\s+(?:calendar|schedule|planner)\b/gi;
const AFTER_PHRASE = /^\s*(?:$|[,.;:!]|(?:for|at|pls|please|thanks)\b)/i;
const DAY = String.raw`(?:today|tonight|tomorrow|tmrw|next|this|(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|satur|sat|sun)(?:day)?\b|\d)`;
const REQUESTED = /^\s*(?:please|pls|plz|hey|can you|could you|add|put|schedule|create|remind me|don['’]?t forget|i need to|i have to|i gotta)\b/i;

const PLEASANTRY = /(?<!\b(?:by|with|for))[\s,]+(thanks|thank you|thx|pls|plz|please|lol|ty)[\s.!]*$/;
const BEFORE_THE_END = /\s(on|at|for|by|from)(?=$|[\s,]+(?:thanks|thank you|thx|pls|plz|please|lol|ty)[\s.!]*$)/;
const ASKS_FOR_THANKS = new Set(['say', 'send', 'write', 'give', 'a', 'the', 'of', 'and', '&', 'w']);
const BEFORE_A_NAME = new Set([...ASKS_FOR_THANKS, 'call', 'text', 'meet', 'see', 'up', 'visit', 'facetime']);

const NEXT_REQUEST = String.raw`please|pls|plz|can you|could you|add|put|schedule|remind me|don['’]?t forget|i need to|i have to|i gotta`;
const BEFORE_A_TASK = /^(?:remind|don|i need|i have to|i gotta|i['’]ve got)/i;
const REQUESTS = [
  String.raw`(?:please|pls|plz)(?=[\s,])`,
  String.raw`hey(?=,|\s+(?:${NEXT_REQUEST})\b)`,
  String.raw`(?:can you|could you)(?=[\s,])`,
  String.raw`(?:remind me to|remind me about|don['’]?t forget to|don['’]?t forget)(?=[\s,])`,
  String.raw`(?:i need to|i have to|i gotta|i have(?! a dream\b)|i['’]ve got to)(?=[\s,])`,
  String.raw`(?:there['’]s|there is)(?=[\s,])`,
].map((words) => new RegExp(`^${words}[\\s,]*`, 'i'));
const GOING_TO = /^[Ii]['’]?m going to(?=\s+\p{Ll})(?:\s+the(?=\s+\p{Ll}))?\s*/u;
const VERB = /^(add|put|schedule|create)(?=\s)\s*/i;
const BEFORE_LOWERCASE = /^(?:a|an|my)\s+(?=\p{Ll})/iu;
const ARTICLE = /^(?:a|an|my)\s+/i;
const PART_OF_A_NAME = /^(?:a?capp?ella\b|la\b|plus\b|chorus line\b|\p{L}(?![\p{L}\p{N}])|\p{Lu})/u;
const ASKED_TO_PUT = /\b(?:please|pls|plz|can you|could you)\s+put\s+(?:a|an|my)\s/i;
const FRAGMENT = new Set('it that this them be go do to the a an my on at for and me about of in with there'.split(' '));

const LINK = /(?:https?:\/\/|www\.)\S+/giu;
const NOT_A_PLACE = /^(?:my|the)\s+(?:calendar|schedule|planner)$/i;

export const capitalizeFirst = (text: string) => text.replace(/^\p{Ll}(?!\p{Lu})/u, (c) => c.toUpperCase());
const capitalized = (word: string) => /^\p{Lu}/u.test(word);

function trimPunctuation(text: string, sentence: string): string {
  const emptied = /\(\s*\)|\[\s*\]/.test(sentence) ? text : text.replace(/(^|\s)(?:\(\s*\)|\[\s*\]|<\s*>)/g, '$1');
  return emptied
    .replace(/\s+/g, ' ')
    .replace(/ ([,;])(?=\s|$)/g, '$1')
    .replace(/([,;])(?:\s*[,;])+/g, '$1')
    .trim()
    .replace(/^(?:(?:[,;]|[:\-–—@|](?=\s))\s*|:(?=\p{L}|\p{N}))+/u, '')
    .replace(/(?:\s*[,;:@|]|\s+[-–—])+$/u, '')
    .trim();
}

function dropCalendar(text: string, sentence: string): string {
  if (!REQUESTED.test(sentence)) return text;
  return text.replace(PHRASE, (phrase: string, at: number) => {
    const beforeTheDay = new RegExp(`${phrase}\\s+(?:for\\s+|on\\s+)?${DAY}`, 'i');
    return AFTER_PHRASE.test(text.slice(at + phrase.length)) || beforeTheDay.test(sentence) ? '' : phrase;
  });
}

function dropPleasantry(text: string, sentence: string): string {
  const found = text.match(PLEASANTRY);
  if (!found) return text;
  const head = text.slice(0, found.index);
  const before = head.split(' ').at(-1)!.toLowerCase();
  const said = found[1];
  if (said === 'ty' && (BEFORE_A_NAME.has(before) || !/\bty[\s.!]*$/.test(sentence))) return text;
  if (said.startsWith('thank') && ASKS_FOR_THANKS.has(before)) return text;
  return before === 'say' ? text : head;
}

function dropDanglingPreposition(text: string, sentence: string): string {
  return text.replace(BEFORE_THE_END, (found: string, preposition: string) =>
    new RegExp(`\\b${preposition}\\s+${DAY}`, 'i').test(sentence) ? '' : found);
}

function dropAsides(title: string, sentence: string): string {
  let text = trimPunctuation(title, sentence);
  for (let last = ''; last !== text; ) {
    last = text;
    const unhooked = dropDanglingPreposition(dropCalendar(text, sentence).trim(), sentence);
    const without = dropDanglingPreposition(dropPleasantry(unhooked, sentence), sentence);
    if (without !== text) text = trimPunctuation(without, sentence);
  }
  return text;
}

function dropRequest(text: string, calendar: { off: boolean; put: boolean }, asked = false): { text: string; asked: boolean } {
  for (const request of [...REQUESTS, GOING_TO]) {
    const found = text.match(request);
    if (!found) continue;
    const rest = text.slice(found[0].length);
    const [, ...later] = found[0].trim().split(/\s+/);
    const isName = !asked && (later.length ? later.some((w) => w !== 'I' && capitalized(w)) : capitalized(rest));
    if (isName) return { text, asked };
    return BEFORE_A_TASK.test(found[0]) && !calendar.off ? { text: rest, asked: true } : dropRequest(rest, calendar, true);
  }
  const verb = text.match(VERB);
  if (!verb) return { text, asked };
  const rest = text.slice(verb[0].length);
  const isRequest = verb[1].toLowerCase() === 'put'
    ? calendar.put
    : calendar.off || asked || BEFORE_LOWERCASE.test(rest);
  return isRequest ? dropRequest(rest, calendar, true) : { text, asked };
}

function dropArticle(text: string): string {
  const article = text.match(ARTICLE);
  if (!article) return text;
  const rest = text.slice(article[0].length);
  return PART_OF_A_NAME.test(rest) ? text : rest;
}

const isFragment = (text: string) =>
  !/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(text) || text.toLowerCase().split(' ').every((w) => FRAGMENT.has(w));

export function tidyTitle(title: string, sentence = title): string {
  const typed = trimPunctuation(title, sentence) || title;
  const bare = dropAsides(title, sentence);
  const offCalendar = new RegExp(PHRASE.source, 'i').test(sentence) && !new RegExp(PHRASE.source, 'i').test(bare);
  const request = dropRequest(bare, { off: offCalendar, put: offCalendar || ASKED_TO_PUT.test(sentence) });
  const addWasRemoved = startsWithAdd(sentence) && !startsWithAdd(title);
  const wanted = request.asked || addWasRemoved ? dropArticle(request.text) : request.text;
  const tidy = isFragment(wanted) ? typed : wanted;
  return title.startsWith(tidy) ? tidy : capitalizeFirst(tidy);
}

export function tidyPlace(location: string | null, sentence: string): string | null {
  if (!location) return null;
  const place = dropAsides(location, sentence);
  return (REQUESTED.test(sentence) && NOT_A_PLACE.test(place)) || !place ? null : place;
}

function withoutTrailingMarks(found: string): string {
  const unopened = (close: string, open: string, text: string) => text.endsWith(close) && text.split(close).length > text.split(open).length;
  let link = found;
  while (/[.,;:!?'"<>]$/.test(link) || unopened(')', '(', link) || unopened(']', '[', link)) link = link.slice(0, -1);
  return link;
}

const linksIn = (text: string) => (text.match(LINK) ?? []).map(withoutTrailingMarks);

export const isLink = (place: string) => linksIn(place)[0] === place;

function isBracketedWithWords(text: string, link: string): boolean {
  const at = text.indexOf(link);
  const before = text.slice(0, at);
  const open = Math.max(before.lastIndexOf('('), before.lastIndexOf('['));
  if (open <= Math.max(before.lastIndexOf(')'), before.lastIndexOf(']'))) return false;
  return !/^[([]\s*$/.test(before.slice(open)) || !/^\s*[)\]]/.test(text.slice(at + link.length));
}

export function takeLink(title: string): { title: string; location: string } | null {
  const links = linksIn(title);
  const [link] = links;
  if (links.length !== 1 || isBracketedWithWords(title, link)) return null;
  const at = title.indexOf(link);
  if (!/(?:^|[\s([<:])$/.test(title.slice(0, at)) || !/^(?:$|[\s)\]>.,;:!?])/.test(title.slice(at + link.length))) return null;
  const without = `${title.slice(0, at)} ${title.slice(at + link.length).replace(/^[.,;:!?]+/, '')}`;
  const rest = trimPunctuation(without, link).replace(/\s(?:at|on|@)$/i, '');
  return isFragment(rest) ? null : { title: capitalizeFirst(rest), location: link };
}

export function maskLinks(text: string): { masked: string; restore: (read: string) => string } {
  const links: string[] = [];
  const masked = text.replace(LINK, (found) => {
    const link = withoutTrailingMarks(found);
    return `zzlink${links.push(link) - 1}zz${found.slice(link.length)}`;
  });
  return { masked, restore: (read) => read.replace(/zzlink(\d+)zz/gi, (mark, i) => links[Number(i)] ?? mark) };
}
