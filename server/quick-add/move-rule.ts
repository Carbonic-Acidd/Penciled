import { startsWithAdd, stripTrigger, type PlanAction, type QuickAddParse } from '../../shared/quick-add.js';
import { addDays, daysBetween, utcToZoned, weekdayOf } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { rankClasses, withoutClassNumbers } from './match-class.js';
import { datePhrase, normalizeWords, parseRule } from './parse-rule.js';

type Landing = Pick<QuickAddParse, 'date' | 'time' | 'durationMinutes'>;
export type MoveReading = {
  action: PlanAction & { op: 'move' };
  words: string;
  verb: string;
  shape: 'moved' | 'hours' | 'nowhere';
  lands?: Landing;
};

type Context = { now: Date; tz: string; today: string; classes: { id: string; name: string }[] };
type Destination = Pick<PlanAction, 'toDate' | 'toTime' | 'toPart' | 'durationMinutes' | 'shiftDays' | 'shiftMinutes' | 'halfUnsaid'> & { bareWeekday?: boolean; lands?: Landing };
type Source = { words: string; from?: string; to?: string; time?: string };

const PAST_VERB = 'moved|pushed|shifted|rescheduled|resched(?:ed)?|bumped|postponed|switched|changed|delayed';
const VERB = `move|moving|push|pushing|shift|shifting|reschedule|rescheduling|resched|bump|bumping|postpone|postponing|switch|switching|change|changing|delay|delaying|${PAST_VERB}`;
const NEVER_A_NAME = /^(?:mov|resched|postpon)/i;
const OK_WITH_FOR = /^(?:resched|postpon)/i;
const LEAD = /^(?:(?:please|pls|plz|hey|ok|okay|also|then|and|plus|oh|so|just|always|permanently|actually|wait|can|could|would|will|you|u|i|we|i['’]?m|we['’]?re|i['’]?ve|we['’]?ve|have|had|need|want|gotta|gonna|going|should|to|let['’]?s|go\s+ahead\s+and)[\s,]+)*/i;
const NOT_TO = new RegExp(`^(?:don['’]?t|do\\s+not|never)\\s+(?:${VERB})\\b`, 'i');
const COMMAND = new RegExp(`^(${VERB})\\s+(.+)$`, 'i');
const HAPPENED = new RegExp(`^(.+?)\\s+(${PAST_VERB}|(?<=(?:\\b(?:is|are)|['’]s)\\s+)moving)\\s+(.+)$`, 'i');
const CANCELLED = /^(.+?)\s+(?:(?:is|was|got)\s+)?cancel\w*\s*(.*?)\s*(?:(?:,|\band\b|\bbut\b)\s*)+(?:(?:it['’]?s|is|was|got)\s+)*(?:moved|rescheduled|pushed)\s+to\s+(.+)$/i;
const AUXILIARY = /(?:\s+(?:is|are|was|were|got|gets|getting|has|have|had|been|being|just|now)|['’]s)+$/i;
const NOW_AT = /^(.+?)(?:\s+(?:is|are)|['’]s)\s+(?:(now|actually)\s+)?(?:(?:at|on)\s+)?(.+?)((?:\s+(?:now|instead))*)$/i;
const INSTEAD = /^(.+?)\s+(?:at|on)\s+(.+?)\s+instead$/i;

const EVERY_WEEK = /\b(?:every|each)\s+(?:week|time|day|month|(?:sun|mon|tues|wednes|thurs|fri|satur)days?)\b|\b(?:from\s+now\s+on|going\s+forward|always|permanently|for\s+good|weekly(?=\s*$)|for\s+(?:the\s+)?(?:whole\s+|entire\s+)?(?:rest\s+of\s+(?:the|this)\s+)?(?:semester|term|quarter|year)|the\s+rest\s+of\s+(?:the|this)\s+(?:semester|term|quarter|year))\b/gi;
const ON_MONDAYS = /\b(?:to|on)\s+(?:\w+\s+and\s+)?(?:sun|mon|tues|wednes|thurs|fri|satur)days\b/i;
const MONDAYS = /\b((?:sun|mon|tues|wednes|thurs|fri|satur)day)s\b/gi;
export function meansEveryWeek(said: string, title: string): boolean {
  const rest = said.toLowerCase().replace(title.toLowerCase(), ' ');
  return rest.search(EVERY_WEEK) >= 0 || ON_MONDAYS.test(rest);
}

const WEEKDAY = '(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?';
const RELATIVE_DAY = 'today|tonight|tomorrow|yesterday';
const MONTH = '(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\\.?';
const NAMES_DAY = new RegExp(`\\b(?:${WEEKDAY}|${RELATIVE_DAY}|weekend|weeks?|days?|\\d{1,2}(?:st|nd|rd|th)|\\d{1,2}/\\d{1,2}|${MONTH}\\s+(?:the\\s+)?\\d{1,2}|\\d{1,2}\\s+(?:of\\s+)?${MONTH})\\b`, 'i');
const BARE_WEEKDAY = new RegExp(`(?<!\\b(?:next|last|this)\\s+)\\b${WEEKDAY}\\b(?!\\s+(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)|,?\\s+${MONTH})`, 'i');
const OTHER_WEEK = /\bweek\b/i;

const BY_NAME: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10 };
const AMOUNT = `half\\s+an?|an?\\s+couple(?:\\s+of)?|${Object.keys(BY_NAME).join('|')}|\\d+(?:\\.\\d+)?`;
const LATER = 'back|later|down';
const EARLIER = 'up|earlier|sooner';
const SHIFT = new RegExp(
  `(?:^|\\s)(?:(${LATER}|${EARLIER}|forward|ahead)\\s+)?(?:by\\s+)?(${AMOUNT})\\s*(minutes?|mins?|hours?|hrs?|days?|weeks?|wks?)(\\s+and\\s+a\\s+half)?(?:\\s+(${LATER}|${EARLIER}|forward|ahead))?$`, 'i',
);
const SHIFT_DIRECTION = new RegExp(`\\b(?:later|${EARLIER})$`, 'i');
const NO_PLACE = /^(?:later(?:\s+(?:on|today|tonight|this\s+week))?|another\s+(?:day|time)|(?:some|a)\s+(?:other|different)\s+(?:day|time)|(?:the\s+)?(?:next|this|another)\s+(?:month|semester|year))$/i;
const PADDING = /\b(?:instead|now|please|pls|plz|thanks|thank\s+you|thx|ugh|lol|lmao|haha|tho|btw|sorry|(?:at\s+)?(?:the\s+)?same\s+(?:time|day)|if\s+(?:possible|you\s+can)|(?:just|only)\s+(?:for\s+)?this\s+(?:once|week|time)|just\s+(?:once|for\s+(?:today|now)))\b/gi;
const CLOCK_HALF = /\d\s*[ap]\.?m?\.?(?![a-z])|\b(?:noon|midday|midnight|morning|afternoon|evening|night|tonight)\b|\b(?:0\d|1[3-9]|2[0-3]):\d\d/i;
const PART = /\b(?:(morning)|(afternoon)|(evening|night|tonight))\b/i;
const HOUR = '\\d{1,2}(?::\\d\\d)?(?!\\d|:|/|\\s*(?:st|nd|rd|th|[ap]\\.?m?)\\b)';

const refuse = (message: string) => new HttpError(422, message);
const squeeze = (text: string) => text.replace(/\s+/g, ' ').trim();

function shiftOf(text: string, verbGoesEarlier = false): { rest: string; shift: Destination } | null {
  const m = text.match(SHIFT);
  if (!m) return null;
  const [whole, before, amount, unit, andHalf, after] = m;
  const direction = (before ?? after ?? '').toLowerCase();
  if (/^(?:forward|ahead)$/.test(direction)) throw refuse('Say the new day or time, so nothing was changed.');
  const said = amount.toLowerCase();
  const count = (/^half/.test(said) ? 0.5 : /couple/.test(said) ? 2 : BY_NAME[said] ?? Number(said)) + (andHalf ? 0.5 : 0);
  const signed = count * (new RegExp(`^(?:${EARLIER})$`).test(direction) || (!direction && verbGoesEarlier) ? -1 : 1);
  const rest = text.slice(0, m.index).trim();
  if (/^[mh]/i.test(unit)) return { rest, shift: { shiftMinutes: Math.round(signed * (/^m/i.test(unit) ? 1 : 60)) } };
  const days = signed * (/^d/i.test(unit) ? 1 : 7);
  return Number.isInteger(days) && days && whole ? { rest, shift: { shiftDays: days } } : null;
}

function withHours(text: string): string {
  const next = `(?=$|\\s+(?:on|this|next|the|to|until|till|${WEEKDAY}|${RELATIVE_DAY}|${MONTH})\\b|\\s*[-–])`;
  return text
    .replace(new RegExp(`^(?:(?:at|around|about|like)\\s+)?(${HOUR})${next}`, 'i'), 'at $1')
    .replace(new RegExp(`(?<=\\b(?:${WEEKDAY}|${RELATIVE_DAY})\\s+)(${HOUR})$`, 'i'), 'at $1');
}

function destinationIn(said: string, { now, tz }: Pick<Context, 'now' | 'tz'>): Destination | 'nowhere' | null {
  const text = squeeze(said.replace(PADDING, ' ').replace(EVERY_WEEK, ' ').replace(MONDAYS, '$1'));
  const [, first, second] = text.match(/^(.+?)\s*(?:,|&|\band\b|\bor\b)\s*(.+)$/i) ?? [];
  if (first && second && destinationIn(first, { now, tz }) && destinationIn(second, { now, tz })) {
    throw refuse('Say one day or time to move it to, so nothing was changed.');
  }
  if (NO_PLACE.test(text)) return 'nowhere';
  if (/^(?:the\s+)?(?:next|following)\s+week$|^the\s+week\s+after$/i.test(text)) return { shiftDays: 7 };
  const later = SHIFT_DIRECTION.test(text) ? shiftOf(text) : null;
  if (later && !later.rest) return later.shift;
  if (/^(?:the\s+)?(?:next|following)\s+day$|^the\s+day\s+after$/i.test(text)) return { shiftDays: 1 };
  const read = parseRule(`Thing ${withHours(text)}`, now, tz, { asAdd: true });
  if (read.refusal) throw refuse(read.refusal.replace('nothing was added', 'nothing was changed'));
  if (read.title !== 'Thing' || read.location || (!read.date && !read.time)) return null;
  const day = NAMES_DAY.test(text) ? read.date : null;
  const [, morning, afternoon] = text.match(PART) ?? [];
  return {
    ...(day ? { toDate: day } : {}),
    ...(read.time ? { toTime: read.time } : PART.test(text) ? { toPart: morning ? 'morning' : afternoon ? 'afternoon' : 'evening' } as const : {}),
    ...(read.durationMinutes ? { durationMinutes: read.durationMinutes } : {}),
    ...(read.time && !CLOCK_HALF.test(text) ? { halfUnsaid: true } : {}),
    bareWeekday: BARE_WEEKDAY.test(text) && !OTHER_WEEK.test(text),
    lands: { date: read.date, time: read.time, durationMinutes: read.durationMinutes },
  };
}

const PRONOUN = /^(?:it|that|this|them|those|these|everything|all|one|thing|things)$/i;
const WHOLE_WEEK = /\b(this|next|last)\s+week['’]?s?\b/i;

function sourceIn(said: string, { now, tz, today, classes }: Context): Source {
  let text = squeeze(said.replace(EVERY_WEEK, ' ').replace(MONDAYS, '$1'))
    .replace(new RegExp(`\\b(${WEEKDAY}|${RELATIVE_DAY}|\\d{1,2}(?:st|nd|rd|th)?)['’]s(?=\\s|$)`, 'gi'), '$1')
    .replace(/^(?:the\s+)?(?:start\s+)?(?:time|date|day)\s+(?:of|for)\s+/i, '')
    .replace(/^(?:my|the)\s+(\d{1,2}(?::\d\d)?)(?=$|\s+(?!\d|[ap]\.?m))/i, 'at $1 ');
  const span: Pick<Source, 'from' | 'to'> = {};
  const week = text.match(WHOLE_WEEK);
  if (week && !new RegExp(`\\b${WEEKDAY}\\b`, 'i').test(text)) {
    const sunday = addDays(today, { this: 0, next: 7, last: -7 }[week[1].toLowerCase()]! - weekdayOf(today));
    if (/this/i.test(week[1])) Object.assign(span, { from: today, to: addDays(sunday, 6) });
    else Object.assign(span, { from: sunday, to: addDays(sunday, 6) });
    text = squeeze(text.replace(week[0], ' '));
  }
  const best = rankClasses(text, classes)[0]?.cls;
  const plain = best ? withoutClassNumbers(text, [best.name]) : text;
  const phrase = datePhrase(plain, now, tz);
  let time: string | undefined;
  if (phrase) {
    const read = parseRule(`Thing ${withHours(squeeze(phrase))}`, now, tz, { asAdd: true });
    if (NAMES_DAY.test(phrase) && read.date) Object.assign(span, { from: read.date, to: read.date });
    time = read.time ?? undefined;
    const [before, after = ''] = text.split(phrase);
    const hour = time ? null : after.match(new RegExp(`^\\s+(${HOUR})\\s*$`));
    text = `${before} ${hour ? '' : after}`;
    if (hour) time = parseRule(`Thing at ${hour[1]}`, now, tz, { asAdd: true }).time ?? undefined;
  }
  const words = squeeze(text)
    .replace(/^(?:(?:my|the|our|from|for|on|at|that|this|['’]s)\s+)+/i, '')
    .replace(/(?:(?:^|\s+)(?:my|the|our|from|for|on|at|back|over|start\s+time|time))+$/i, '')
    .trim();
  return { words: PRONOUN.test(words) ? '' : words, ...span, ...(time ? { time } : {}) };
}

type Split = { source: string; to: Destination | 'nowhere'; after: string };

function split(rest: string, joiner: RegExp, context: Context): Split | null {
  for (const m of rest.matchAll(joiner)) {
    const after = rest.slice(m.index + m[0].length);
    const to = destinationIn(after, context);
    if (to) return { after, source: rest.slice(0, m.index).replace(/(?:^|\s+)(?:back|up|over|out)$/i, ''), to };
  }
  return null;
}

const TO = /(?:^|\s+)(?:to|til|till|until)\s+/gi;
const TO_OR_FOR = /(?:^|\s+)(?:to|til|till|until|for)\s+/gi;
const looksLikeHours = ({ source, to, after }: Split) => to !== 'nowhere' && ENDS_IN_HOUR.test(source) && !/\bfrom\b/i.test(source) && STARTS_WITH_HOUR.test(after);
const ENDS_IN_HOUR = new RegExp(`(?<!\\b${MONTH}\\s+(?:the\\s+)?|/)(?<!\\d)\\d{1,2}(?::\\d\\d)?\\s*(?:[ap]\\.?m?\\.?)?$`, 'i');
const STARTS_WITH_HOUR = /^\s*(?:at\s+)?\d{1,2}(?::\d\d)?(?!\d|\/|\s*(?:st|nd|rd|th|days?|weeks?)\b)/i;

function reading(said: string, verb: string, from: Source, to: Destination | 'nowhere', shape: MoveReading['shape'], { today }: Context): MoveReading {
  const { bareWeekday, lands, ...destination } = to === 'nowhere' ? { bareWeekday: false } : to;
  const day = from.from;
  if (bareWeekday && destination.toDate && day && day > today) {
    const weekOf = (date: string) => addDays(date, -weekdayOf(date));
    destination.toDate = addDays(destination.toDate, Math.max(0, daysBetween(weekOf(destination.toDate), weekOf(day))));
  }
  const target = { type: 'event' as const, words: from.words || null, from: from.from, to: from.to, time: from.time };
  return { action: { op: 'move', said, target, ...destination }, words: from.words, verb, shape, ...(lands ? { lands } : {}) };
}

export const isStatement = ({ verb, action }: MoveReading) => !COMMAND.test((action.said ?? '').replace(LEAD, '')) || verb === 'is';

export function readMove(typed: string, now: Date, tz: string, classes: Context['classes'] = []): MoveReading | null {
  if (startsWithAdd(typed)) return null;
  const said = stripTrigger(typed);
  const context: Context = { now, tz, today: utcToZoned(now, tz).date, classes };
  const plain = squeeze(normalizeWords(said)).replace(/[^\p{L}\p{N}]+$/u, '');
  const text = plain.replace(LEAD, '');
  if (NOT_TO.test(text)) throw refuse('That says not to, so nothing was changed.');
  const done = (verb: string, source: string, to: Destination | 'nowhere', shape: MoveReading['shape'] = to === 'nowhere' ? 'nowhere' : 'moved') =>
    reading(said, verb, sourceIn(source, context), to, shape, context);

  const command = text.match(COMMAND);
  if (command) {
    const [, verb] = command;
    const particle = command[2].match(/^(back|up|over)\s+(?=\S)/i)?.[1];
    const rest = particle ? command[2].slice(particle.length).trim() : command[2];
    const found = split(rest, OK_WITH_FOR.test(verb) ? TO_OR_FOR : TO, context);
    if (found) {
      return done(verb, found.source, found.to, looksLikeHours(found) ? 'hours' : undefined);
    }
    if (/\s(?:to|until|till)\s/i.test(` ${rest} `)) return null;
    const shifted = shiftOf(rest, particle?.toLowerCase() === 'up');
    if (shifted) return done(verb, shifted.rest, shifted.shift);
    return NEVER_A_NAME.test(verb) || /^push/i.test(verb) ? done(verb, rest, 'nowhere') : null;
  }

  const [, cancelled, day, place] = text.match(CANCELLED) ?? [];
  const instead = place ? destinationIn(place, context) : null;
  if (instead) return done('moved', `${cancelled} ${day}`, instead);

  const happened = text.match(HAPPENED);
  if (happened) {
    const [, before, verb, after] = happened;
    const source = before.replace(AUXILIARY, '');
    const from = after.match(/^from\s+(.+?)\s+to\s+(.+)$/i);
    const joined = (rest: string) => (sourceIn(rest, context).words ? rest : `${source} ${from ? `from ${from[1]}` : ''} ${rest}`);
    const to = split(from ? `to ${from[2]}` : after.replace(/^(?:back|up|over)\s+(?=(?:to|til|till|until|for)\s)/i, ''), OK_WITH_FOR.test(verb) ? TO_OR_FOR : TO, context);
    if (to) return done(verb, joined(to.source), to.to, looksLikeHours(to) ? 'hours' : undefined);
    const shifted = shiftOf(after);
    return shifted && done(verb, joined(shifted.rest), shifted.shift);
  }

  const isNow = text.match(NOW_AT);
  const to = isNow && (isNow[2] || isNow[4]) ? destinationIn(isNow[3], context) : null;
  if (isNow && to) return done('is', isNow[1], to);
  const swapped = text.match(INSTEAD);
  const there = swapped ? destinationIn(swapped[2], context) : null;
  return swapped && there ? done('is', swapped[1], there) : null;
}

export function inheritedMove(left: string, right: string, now: Date, tz: string): string | null {
  const before = readMoveOrNull(left, now, tz);
  if (!before || before.shape !== 'moved' || !new RegExp(`^(?:${VERB})$`, 'i').test(before.verb)) return null;
  const piece = `move ${right}`;
  return readMoveOrNull(piece, now, tz)?.shape === 'moved' ? piece : null;
}

function readMoveOrNull(text: string, now: Date, tz: string): MoveReading | null {
  try {
    return readMove(text, now, tz);
  } catch (e) {
    if (e instanceof HttpError) return null;
    throw e;
  }
}

export const isMove = (text: string, now: Date, tz: string) => readMoveOrNull(text, now, tz)?.shape === 'moved';
export const isCancelledAndMoved = (text: string) => CANCELLED.test(text);
export const isMoveCommand = (text: string, now: Date, tz: string) => isMove(text, now, tz) && COMMAND.test(text.replace(LEAD, ''));
