import { startsWithAdd } from '../../shared/quick-add.js';

const CALENDAR = /(?<!what['’]?s)(?:^|\s+)(?:(?:on|to|in|into|onto)\s+my\s+(?:calendar|schedule|planner)\b|(?:on|to|in|into|onto)\s+the\s+(?:calendar|schedule|planner)(?=\s*(?:$|[,.;:!]|(?:for|at|pls|please|thanks)\b)))/gi;
const PLEASANTRY = /[\s,]+(thanks|thank you|thx|pls|plz|please|lol|ty)[\s.!]*$/i;
const ASKS_FOR_THANKS = new Set(['say', 'send', 'write', 'give', 'a', 'the', 'of', 'and', '&', 'with', 'w']);
const BEFORE_A_NAME = new Set([...ASKS_FOR_THANKS, 'call', 'text', 'meet', 'for', 'see', 'visit', 'facetime']);

const REQUESTS = [
  String.raw`please|pls|plz|hey`,
  String.raw`can you|could you`,
  String.raw`remind me to|remind me about|don['’]?t forget to|don['’]?t forget`,
  String.raw`i need to|i have to|i gotta|i have(?! a dream\b)|i['’]ve got to`,
  String.raw`there['’]s|there is`,
].map((words) => new RegExp(`^(?:${words})(?=[\\s,])[\\s,]*`, 'i'));
const GOING_TO = /^[Ii]['’]?[Mm] going to(?=\s+\p{Ll})(?:\s+(?:the|a|an|my)(?=\s))?\s*/u;
const VERB = /^(add|put|schedule|create)(?=\s)\s*/i;
const ARTICLE = /^(a|an|my)\s+(?!capella\b)(?=(\S+))/i;
const PART_OF_THE_TASK: Record<string, RegExp> = {
  add: /^drop\b/i,
  put: /^(?:options?|put|call|in|on|up|down|away|out|back)\b/i,
};
const FRAGMENT = new Set('it that this them be go do to the a an my on at for and me about of in with there'.split(' '));

const SHORT_WORDS = new Set('a an and are at be bike book buy by call car club cook dad day do due eat end exam fair for gym get go help hike hw in is job lab last meet mom my nap new next of on or out pay play pick prep quiz read run see show sign swim talk team test text the tour to trip up walk wash we week with work yoga'.split(' '));

const LINK = /(?:https?:\/\/|www\.)\S*[^\s.,;:!?)\]]/giu;
const NOT_A_PLACE = /^(?:my|the)\s+(?:calendar|schedule|planner)$/i;

function trimPunctuation(text: string): string {
  return text
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/ ([,;:])(?=\s|$)/g, '$1')
    .replace(/([,;:])(?:\s*[,;:])+/g, '$1')
    .trim()
    .replace(/^(?:(?:[,;]|[:\-–—@|](?=\s))\s*|:(?=\p{L}|\p{N}))+/u, '')
    .replace(/(?:\s*[,;:@|]|\s+[-–—])+$/u, '')
    .trim();
}

const capitalized = (word: string | undefined) => !!word && /^\p{Lu}/u.test(word);
export const capitalizeFirst = (text: string) => text.replace(/^\p{Ll}(?!\p{Lu})/u, (c) => c.toUpperCase());

function dropPleasantry(text: string, sentence: string, shouted: boolean): string {
  const found = text.match(PLEASANTRY);
  if (!found) return text;
  const head = text.slice(0, found.index);
  const previous = head.split(' ').at(-1)!;
  const before = previous.toLowerCase();
  const said = found[1];
  if (!shouted && capitalized(said) && capitalized(previous)) return text;
  if (/^ty$/i.test(said) && !/\bty[\s.!]*$/i.test(sentence)) return text;
  if (/^ty$/i.test(said)) return BEFORE_A_NAME.has(before) || (!shouted && said !== 'ty') ? text : head;
  if (/^thank/i.test(said) && ASKS_FOR_THANKS.has(before)) return text;
  return before === 'say' ? text : head;
}

function dropAsides(title: string, sentence: string, shouted: boolean): string {
  let text = trimPunctuation(title);
  for (let last = ''; last !== text; ) {
    last = text;
    const without = dropPleasantry(text.replace(CALENDAR, ' ').trim(), sentence, shouted);
    if (without !== text) text = trimPunctuation(without.replace(/\s(?:on|at|for|by|from)$/i, ''));
  }
  return text;
}

function dropArticle(text: string, sentence: string, shouted: boolean): string {
  const found = text.match(ARTICLE);
  if (!found) return text;
  const [said, article, next] = found;
  const named = !shouted && capitalized(next) && !sentence.includes(`${article.toLowerCase()} ${next}`);
  return named ? text : text.slice(said.length);
}

function dropRequest(text: string, shouted: boolean, asked: boolean): { text: string; asked: boolean } {
  const isName = (said: string, rest: string) => {
    if (shouted || asked) return false;
    const [, ...later] = said.trim().split(/\s+/);
    return later.length ? later.some((w) => w !== 'I' && capitalized(w)) : capitalized(rest);
  };
  for (const request of [...REQUESTS, GOING_TO]) {
    const found = text.match(request);
    if (!found) continue;
    const rest = text.slice(found[0].length);
    return isName(found[0], rest) ? { text, asked } : dropRequest(rest, shouted, true);
  }
  const verb = text.match(VERB);
  if (!verb) return { text, asked };
  const [said, word] = verb;
  const rest = text.slice(said.length);
  if (!asked && !ARTICLE.test(rest)) {
    const task = PART_OF_THE_TASK[word.toLowerCase()];
    if (!task || task.test(rest) || isName(word, rest)) return { text, asked };
  }
  return dropRequest(rest, shouted, true);
}

const isFragment = (text: string) =>
  !/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(text) || text.toLowerCase().split(' ').every((w) => FRAGMENT.has(w));

function isShouted(sentence: string): boolean {
  const letters = sentence.match(/\p{L}/gu) ?? [];
  return letters.length >= 4 && /\s/.test(sentence.trim()) && !/\p{Ll}/u.test(sentence);
}

function calm(title: string): string {
  const lowered = title.replace(/[\p{L}\p{N}'’]+/gu, (word) => {
    const lower = word.toLowerCase();
    const acronym = word.length <= 4 && !SHORT_WORDS.has(lower);
    return acronym || /\d/.test(word) || lower === 'i' ? word : lower;
  });
  return capitalizeFirst(lowered);
}

export function tidyTitle(title: string, sentence = title): string {
  const shouted = isShouted(sentence);
  const typed = trimPunctuation(title) || title;
  const bare = dropAsides(title, sentence, shouted);
  const request = dropRequest(bare, shouted, new RegExp(CALENDAR.source, 'i').test(title) && bare !== typed);
  const wanted = request.asked || startsWithAdd(sentence) ? dropArticle(request.text, sentence, shouted) : request.text;
  const tidy = isFragment(wanted) ? typed : wanted;
  if (shouted && !/\p{Ll}/u.test(tidy)) return calm(tidy);
  return title.startsWith(tidy) ? tidy : capitalizeFirst(tidy);
}

export function tidyPlace(location: string | null): string | null {
  if (!location) return null;
  const place = dropAsides(location, location, false);
  return NOT_A_PLACE.test(place) ? null : place || null;
}

export const isLink = (place: string) => place.match(LINK)?.[0] === place;

export function takeLink(title: string): { title: string; location: string } | null {
  const links = title.match(LINK);
  if (links?.length !== 1) return null;
  const [location] = links;
  const rest = trimPunctuation(title.replace(location, ' ')).replace(/\s(?:at|on|@)$/i, '');
  return isFragment(rest) ? null : { title: capitalizeFirst(rest), location };
}

export function maskLinks(text: string): { masked: string; restore: (read: string) => string } {
  const links: string[] = [];
  const masked = text.replace(LINK, (link) => `zzlink${links.push(link) - 1}zz`);
  return { masked, restore: (read) => read.replace(/zzlink(\d+)zz/gi, (mark, i) => links[Number(i)] ?? mark) };
}
