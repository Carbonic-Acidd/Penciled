import { normalizeWords, datePhrase, detectKind, doneCue, isDeleteCommand, isPastTense, parseRule } from './parse-rule.js';
import { classMatchScore, matchClass, rankClasses } from './match-class.js';

export type ClassName = { id: string; name: string };

const BOUNDARY =
  /(\s*;\s*|(?<!\b(?:dr|mr|mrs|ms|prof|st|vs|mt|ft|[a-z]))\.\s+(?=\p{L})|\s*,\s*(?:(?:and\s+then|and\s+also|then|also|and|plus)\s+)?|(?<!\b(?:i|oh))\s+(?:and\s+then|and\s+also|then|also|plus|&|and)\s+|\s+(?=(?:i\s+also|oh\s+and)\b))/iu;
const SOFT = /^\s*(?:,\s*(?:and)?|and|&)\s*$/i;
const COMMA = /^\s*,\s*$/;

const LEAD = /^(?:(?:also|then|and|plus|oh|please|pls)\b[\s,]*)+/i;
const COMMAND =
  /^(?:add(?!\s*\/|\s+drop\b)|schedule(?!\s+(?:review|meeting|planning)\b)|create|put|book(?!\s+(?:club|fair|sale|store|swap|signing|launch|report)\b)|plan(?!\s+(?:b|review|meeting|session)\b)|set\s+up|remind\s+me|new(?!\s+(?:year'?s?|student|members?)\b)|skip(?:ping)?|finish(?:ed)?|submit(?:ted)?|turned\s+in|done\s+with|check\s+off|cross\s+off|no)\s+(?=\S)/i;
const HAVE = /^(?:i\s+(?:also\s+)?have|i've\s+got|there's)\b/i;
const CAPITALIZED_NAME = /^\p{Lu}\p{Ll}*[\s-]+\p{Lu}/u;
const FINISH_VERB = /^(?:i\s+)?(?:just\s+)?(finished|submitted|completed|done\s+with|turned\s+in|handed\s+in|check(?:ed)?\s+off|cross(?:ed)?\s+off)\b/i;
const SESSION = /\b(?:class(?:es)?|calss|clas|lecture|lectures|lab|recitation|seminar|discussion|section|practice|meeting|lesson)\b/i;
const OWN_VERB = /^(?!(?:all|also|both|the|my|our)\b)\p{L}+\s+(?:(?:on|for)\s+)?(?:the|my|our|an?)\s|^work\s+on\b/iu;
const REASON = /^(?:i\b|i'm|im\b|it\b|it's|its\b|because|bc\b|cuz|cause|since|so\b|we\b|he\b|she\b|they\b|that\b)|\b(?:is|are|am|was|were)\b/i;
const DAY =
  /\b(?:(?:mon|tues?|wed(?:s|nes)?|thu(?:rs?)?|fri|satur|sat|sun)(?:day)?|today|tonight|tomorrow|tmrw|tmr|yesterday|\d{1,2}(?:st|nd|rd|th)|(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\.?\s+\d{1,2}|\d{1,2}\/\d{1,2})\b/i;
const WEEKDAY = /^(?:(?:next|this|on)\s+)*(?:mon|tues?|wed(?:s|nes)?|thu(?:rs?)?|fri|satur|sat|sun)(?:day)?\b/i;
const NAMED_DAY = new RegExp(`(?:\\b(?:next|this|last)\\s+)?${DAY.source}(?:\\s+(?:next|this|last)\\s+week\\b)?`, 'i');
const FROM_NOW = /\b(?:in|within|now|ago)\b/i;
const GOES_ON = /^\s*(?:,\s*(?:and\s+|then\s+|and\s+then\s+)?|and\s+|&\s+|then\s+|and\s+then\s+)$/i;
const REPEATING = /\b(?:every|weekly|between|from)\b/i;
const EMPTY_WORDS = new Set(
  'a an the my our on at in for by due to from with until till of and or too also then plus next this last week oh um uh ok okay please pls thanks i me'.split(' '),
);
const PREPOSITION = /^(?:in|at|@|for|with|to|from|by|due|until|till)\b/i;

type Context = { now: Date; tz: string; classes: ClassName[] };
type Piece = { text: string; inherited: boolean };

export function splitRequests(text: string, now: Date, tz: string, classes: ClassName[]): string[] {
  const context = { now, tz, classes };
  const [first, ...rest] = text.split(BOUNDARY);
  const pieces: Piece[] = [];
  let current: Piece = { text: first, inherited: false };
  for (let i = 0; i < rest.length; i += 2) {
    const separator = rest[i];
    const next = cut(current.text, separator, rest.slice(i + 1), context);
    if (next) {
      pieces.push(current);
      current = next;
    } else {
      current = { ...current, text: current.text + separator + rest[i + 1] };
    }
  }
  if (!pieces.length) return [text];
  return shareDays([...pieces, current], context);
}

function cut(left: string, separator: string, following: string[], context: Context): Piece | null {
  const { now, tz, classes } = context;
  const raw = following[0].replace(/[\s;,.]+$/, '');
  const right = raw.replace(LEAD, '').replace(/^i\s+also\b/i, 'i');
  if (!hasTitle(left, context) || !/[\p{L}\p{N}]/u.test(right)) return null;
  const own: Piece = { text: right, inherited: false };

  if (isOnlyDay(right, context)) {
    const moved = moveToDay(left, right, separator, context);
    return moved ? { text: moved, inherited: false } : null;
  }
  if (!hasTitle(right, context)) return null;
  if (startsCommand(right, context)) return own;

  const soft = SOFT.test(separator);
  const leftDay = datePhrase(left, now, tz);
  const namesThing = !!matchClass(right, classes) || SESSION.test(right);
  const work = detectKind(right) !== 'event';
  if (soft && !leftDay && isOneClassName(left, separator, right, classes)) return null;
  if (soft && hasOpenList(left, leftDay) && !namesThing && !work && !(leftDay && datePhrase(right, now, tz))) return null;

  if (doneCue(left) === 'strong') {
    if (doneCue(right) === 'strong') return own;
    if (REASON.test(right) || (isDeleteCommand(left) && OWN_VERB.test(right))) return null;
    if (!namesThing && parseRule(right, now, tz).time) return own;
    const endsWithDay = !!leftDay && left.toLowerCase().endsWith(leftDay.toLowerCase());
    if (!namesThing && !work && !(soft && (endsWithDay || matchClass(left, classes)))) return null;
    return { text: inheritVerb(left, right, context), inherited: soft };
  }

  return bothDated(left, separator, following, context) ? { ...own, text: onSameDay(left, separator, right, context) } : null;
}

function onSameDay(left: string, separator: string, right: string, { now, tz }: Context): string {
  const day = left.match(NAMED_DAY)?.[0];
  const phrase = datePhrase(right, now, tz);
  const saysOnlyTime = !!phrase && !DAY.test(normalizeWords(right)) && !FROM_NOW.test(phrase) && !!parseRule(right, now, tz).time;
  return day && saysOnlyTime && GOES_ON.test(separator) ? `${right} ${day}` : right;
}

function startsCommand(right: string, context: Context): boolean {
  if (CAPITALIZED_NAME.test(right)) return false;
  const normalized = normalizeWords(right);
  if (HAVE.test(normalized)) return !!datePhrase(right, context.now, context.tz);
  if (COMMAND.test(normalized)) return true;
  const verb = normalized.split(/\s+/)[0];
  if (/^mark$/i.test(verb)) return doneCue(right) === 'strong';
  return doneCue(verb) === 'strong' && normalized.length > verb.length;
}

function bothDated(left: string, separator: string, following: string[], context: Context): boolean {
  const { now, tz } = context;
  const before = parseRule(left, now, tz);
  if (!before.date && !before.time) return false;
  let right = following[0].replace(LEAD, '');
  for (let i = 1; ; i += 2) {
    const after = parseRule(right, now, tz);
    if (after.date || after.time) {
      if (!SOFT.test(separator)) return true;
      return DAY.test(normalizeWords(right)) || (!!before.time && !!after.time);
    }
    const more = following[i + 1];
    if (more === undefined || !SOFT.test(following[i]) || startsCommand(more.replace(LEAD, ''), context)) return false;
    right += following[i] + more;
  }
}

function hasTitle(text: string, { now, tz }: Context): boolean {
  const phrase = datePhrase(text, now, tz);
  const rest = (phrase ? text.replace(phrase, ' ') : text).trim();
  if (PREPOSITION.test(rest)) return false;
  return (rest.toLowerCase().match(/[\p{L}']+/gu) ?? []).some((word) => !EMPTY_WORDS.has(word));
}

function isOnlyDay(right: string, { now, tz }: Context): boolean {
  const phrase = datePhrase(right, now, tz);
  if (!phrase || !DAY.test(normalizeWords(phrase))) return false;
  const rest = right.replace(phrase, ' ').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return rest.every((word) => EMPTY_WORDS.has(word));
}

function moveToDay(left: string, right: string, separator: string, { now, tz }: Context): string | null {
  const phrase = datePhrase(left, now, tz);
  if (!phrase || !left.includes(phrase) || REPEATING.test(left)) return null;
  const day = phrase.match(new RegExp(`(?:(?:next|this)\\s+)?${DAY.source}`, 'i'))?.[0];
  if (!day) return null;
  if (COMMA.test(separator) && !(WEEKDAY.test(normalizeWords(day)) && WEEKDAY.test(normalizeWords(right)))) return null;
  const keepsTime = !!parseRule(left, now, tz).time && !parseRule(right, now, tz).time;
  return left.replace(phrase, () => (keepsTime ? phrase.replace(day, () => right) : right));
}

function hasOpenList(left: string, leftDay: string | null): boolean {
  const tail = leftDay ? left.slice(left.indexOf(leftDay) + leftDay.length) : left;
  return /\b(?:with|between)\b/i.test(tail);
}

function isOneClassName(left: string, separator: string, right: string, classes: ClassName[]): boolean {
  const best = rankClasses(left + separator + right, classes)[0]?.cls;
  return !!best && /\band\b|&/i.test(best.name) && classMatchScore(left, best.name) > 0 && classMatchScore(right, best.name) > 0;
}

function inheritVerb(left: string, right: string, { now, tz }: Context): string {
  const day = datePhrase(right, now, tz) ? null : datePhrase(left, now, tz);
  const finish = left.replace(LEAD, '').match(FINISH_VERB)?.[1];
  const piece = isDeleteCommand(left) ? `delete ${right}` : finish ? `${finish} ${right}` : isPastTense(left) ? `${right} was canceled` : `cancel ${right}`;
  return day ? `${piece} ${day}` : piece;
}

function shareDays(pieces: Piece[], { now, tz, classes }: Context): string[] {
  const texts = pieces.map((piece) => piece.text);
  for (let i = texts.length - 2; i >= 0; i--) {
    if (!pieces[i + 1].inherited || datePhrase(texts[i], now, tz)) continue;
    const day = datePhrase(texts[i + 1], now, tz);
    if (day && matchClass(texts[i], classes) && matchClass(texts[i + 1], classes)) texts[i] = `${texts[i]} ${day}`;
  }
  return texts;
}
