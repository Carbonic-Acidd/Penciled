import type { ParsedResult } from 'chrono-node';
import { addDays, weekdayOf } from '../../shared/time.js';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const ANY_WEEKDAY = `(?:${WEEKDAYS.join('|')}|sun|mon|tues?|wed|thur?s?|fri|sat)`;

const LOOKALIKE_MONTH = /(?<![\p{L}\p{N}/-])(?:april|may|june|march|august|jan)(?![\p{L}\p{N}])/giu;
const SHORT_WEEKDAY = /(?<![\p{L}\p{N}/-])(?:sun|mon|wed|fri|sat)(?![\p{L}\p{N}])/giu;
const KNOWN_PHRASE: Record<string, RegExp> = {
  sat: /^\s+(?:prep|test|exam|scores?|class|practice|tutoring|review|words|math|book)\b/i,
  sun: /^\s+(?:salutations?|bear|dance|burn|screen|tan)\b/i,
};
const FULL_WEEKDAY: Record<string, string> = { sun: 'sunday', mon: 'monday', wed: 'wednesday', fri: 'friday', sat: 'saturday' };
const SITS_THE_SAT = /\b(?:study|studying|prep|practice|take|taking)\b[^,;:.]*\bthe\s+$/i;
const DAY_OR_TIME_NEXT = new RegExp(`^(?:\\s*$|\\s+(?:\\d|(?:on|at|next|this|today|tonight|tomorrow|noon)\\b|${ANY_WEEKDAY}\\b|${MONTH}\\.?\\s*\\d))`, 'i');
const NEW_CLAUSE = /[,;:]|\b(?:and|then|but|so|because|cuz|if|leaves?|moved)\b/i;
const NAMED_AFTER_A_WEEKDAY = /\b(?:black friday|cyber monday|taco tuesday|trivia tuesday|giving tuesday|fat tuesday|wine wednesday|thirsty thursday|super bowl sunday|selection sunday)\b/gi;
const SAYS_WHO = /(?:\b(?:with|w|call|text|facetime|email)|(?<!\b(?:track|swim|dive|ski)\s+)\bmeet)\s*\/?\s+$/i;
const PERSON = /^(?:april|may|june|august|jan)$/i;
const SAYS_WHEN = /(?:\b(?:in|on|next|this|last|until|till|by|due|from|since|of|through|thru|to|every|before|after|for|early|late|mid|starts?|starting|begins?|ends?)\s+|[-–]\s*)$/i;
const NUMBER_NEXT = /^(?:\.?\s*\d|\s+(?:the\s+)?(?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|\p{L}+teenth|twentieth|twenty|thirtieth|thirty)\b)/iu;
const DATE_GOES_ON = new RegExp(
  `^(?:\\s*(?:[^\\p{L}\\s'’]|$)|\\s+(?:(?:at|from|in|on|by|to|till|until|thru|through|am|pm|noon|midnight|morning|afternoon|evening|night|and|or|next|this|every|week|with)\\b|${MONTH}\\.?\\s*\\d))`,
  'iu',
);
const POSSESSIVE = /^['’]s\b/i;

const FIRM_DAY = new RegExp(
  `\\b(?:today|tonight|tomorrow|${WEEKDAYS.join('|')}|(?:sun|mon|wed|fri|sat)(?=\\s*(?:\\d|$|at\\b|noon\\b|morning\\b|afternoon\\b|evening\\b|night\\b))|${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}\\s+${MONTH}|\\d{1,2}/\\d{1,2}|the\\s+\\d{1,2}(?:st|nd|rd|th))\\b`,
  'gi',
);
const ONLY_MENTIONED = /\b(?:for|before|after|about|of|re)\s+(?:the\s+)?$/i;
const DEADLINE = /\b(?:by|due)\s+(?:on\s+)?$/i;

const hide = (word: string) => `${word[0]}q${word.slice(2)}`;

function otherDays(text: string, from: number, to: number) {
  return [...text.matchAll(FIRM_DAY)].filter(({ index, 0: day }) =>
    (index + day.length <= from || index >= to)
    && !ONLY_MENTIONED.test(text.slice(0, index))
    && !POSSESSIVE.test(text.slice(index + day.length)));
}

const namesAnotherDay = (text: string, from: number, to: number) => otherDays(text, from, to).length > 0;

function hasItsDayElsewhere(text: string, from: number, to: number): boolean {
  return otherDays(text, from, to).some(({ index, 0: day }) => {
    const between = index >= to ? text.slice(to, index) : text.slice(index + day.length, from);
    return !NEW_CLAUSE.test(between) && !DEADLINE.test(text.slice(0, index));
  });
}

function saysItAgainWithATime(after: string, word: string): boolean {
  const again = new RegExp(`\\b(?:${word}|${FULL_WEEKDAY[word.toLowerCase()]})\\s+(?:at\\s+)?(?:\\d|noon\\b|midnight\\b)`, 'i').exec(after);
  return !!again && !NEW_CLAUSE.test(after.slice(0, again.index));
}

function isShortWeekdayName(text: string, word: string, from: number): boolean {
  const before = text.slice(0, from);
  const to = from + word.length;
  const after = text.slice(to);
  if (word.toLowerCase() === 'sat' && SITS_THE_SAT.test(before) && DAY_OR_TIME_NEXT.test(after)) return true;
  if (saysItAgainWithATime(after, word)) return true;
  return !!KNOWN_PHRASE[word.toLowerCase()]?.test(after) && hasItsDayElsewhere(text, from, to);
}

function isMonthName(text: string, word: string, from: number): boolean {
  const before = text.slice(0, from);
  const after = text.slice(from + word.length);
  if (NUMBER_NEXT.test(after) || /\d(?:st|nd|rd|th)?\s+(?:of\s+)?$/i.test(before)) return false;
  if (/\bthe\s+$/i.test(before) || (PERSON.test(word) && (SAYS_WHO.test(before) || POSSESSIVE.test(after)))) return true;
  if (SAYS_WHEN.test(before) || DATE_GOES_ON.test(after)) return false;
  return namesAnotherDay(text, from, from + word.length);
}

export function hideNames(text: string): string {
  const phrasesHidden = text.replace(NAMED_AFTER_A_WEEKDAY, (phrase, from: number) => {
    if (!namesAnotherDay(text, from, from + phrase.length)) return phrase;
    const day = phrase.lastIndexOf(' ') + 1;
    return phrase.slice(0, day) + hide(phrase.slice(day));
  });
  return phrasesHidden
    .replace(SHORT_WEEKDAY, (word, from: number) => (isShortWeekdayName(phrasesHidden, word, from) ? hide(word) : word))
    .replace(LOOKALIKE_MONTH, (word, from: number) => (isMonthName(phrasesHidden, word, from) ? hide(word) : word));
}

const CLOCK = /\d\s*[ap]\.?m?\b|\d:\d\d|\bnoon\b|^(?:at|@)\s*\d{1,2}$/i;
const TIME_LEAD = /(?:\b(?:at|from|around)|@)\s*$/i;
const TIED_TO_TIME = /\b(?:before|after|by|until|till)\s*$/i;
const TIES_DAY_ELSEWHERE = /[,;:&]|\b(?:then|but|or|until|till|regarding|re|about|for|so|because|cuz|if|that|prior|before|after|is|are|due|leaves?|from|to|every|by|since)\b/i;
const LEADS_AWAY = /\b(?:for|before|after|about|of|re|regarding|until|till|every|by|due|from|since|prior to)\s+(?:the\s+)?$/i;
const ACTS_ON_THE_DAY = /^\s*(?:(?:i\s+)?(?:need|have|got)\s+to\s+)?(?:tell|ask|text|email|message|plan|check|remind|discuss|decide|confirm|book(?!\s+(?:club|fair))|buy|figure|send|print|cancel)\b/i;
const NOTHING_MORE = /^(?:[^\p{L}\p{N}]*$|\s+(?:at|in|@|with|w)\s)/iu;

const isDayAlone = ({ start, end }: ParsedResult) => !end && !start.isCertain('hour') && (start.isCertain('day') || start.isCertain('weekday'));
const isTimeAlone = ({ start, text }: ParsedResult) =>
  start.isCertain('hour') && !start.isCertain('day') && !start.isCertain('weekday') && !start.isCertain('month') && !/^in\b|midnight/i.test(text) && CLOCK.test(text);

function tiedOnlyToEachOther(text: string, day: ParsedResult, time: ParsedResult): boolean {
  const [first, second] = day.index < time.index ? [day, time] : [time, day];
  const between = text.slice(first.index + first.text.length, second.index);
  const tail = text.slice(second.index + second.text.length);
  return !TIES_DAY_ELSEWHERE.test(between) && !/\band\b/i.test(between)
    && !TIES_DAY_ELSEWHERE.test(tail) && NOTHING_MORE.test(tail)
    && !(first === time && ACTS_ON_THE_DAY.test(between)) && !POSSESSIVE.test(text.slice(day.index + day.text.length))
    && !LEADS_AWAY.test(text.slice(0, first.index)) && !TIED_TO_TIME.test(text.slice(0, time.index));
}

export function joinDayAndTime(text: string, readAll: (text: string) => ParsedResult[], length: RegExp): string {
  const withoutLength = (said: string) => said.replace(length, (words) => ' '.repeat(words.length));
  const bare = withoutLength(text);
  const results = readAll(bare);
  const day = results.find(isDayAlone);
  const time = results.find(isTimeAlone);
  if (results.length !== 2 || !day || !time) return text;
  if (!tiedOnlyToEachOther(bare, day, time)) return text;
  const beforeTime = text.slice(0, time.index);
  const said = /^(?:at|from|@)/i.test(time.text) ? time.text : `at ${time.text}`;
  const edits = [
    { from: beforeTime.replace(TIME_LEAD, '').length, to: time.index + time.text.length, put: ' ' },
    { from: day.index + day.text.length, to: day.index + day.text.length, put: ` ${said} ` },
  ].sort((a, b) => b.from - a.from);
  const joined = edits.reduce((out, { from, to, put }) => out.slice(0, from) + put + out.slice(to), text).replace(/\s+/g, ' ').trim();
  return readAll(withoutLength(joined)).length === 1 ? joined : text;
}

const COUNTS: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const COUNT = `${Object.keys(COUNTS).join('|')}|\\d{1,2}`;
const WEEKS_FROM = new RegExp(
  `(?:(?<!\\bfor\\s+)\\b(${COUNT})\\s+weeks?|^week)\\s+from\\s+(today|tomorrow|${WEEKDAYS.join('|')})\\b(?!\\s*(?:-|to\\b|through\\b))`,
  'gi',
);
const DAY_AFTER_TOMORROW = /\b(?:the\s+)?day\s+after\s+tomorrow\b/gi;

const spellDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });

export function pinDayPhrases(text: string, today: string): string {
  const daysAhead = (day: string) => {
    if (day === 'today') return 0;
    return day === 'tomorrow' ? 1 : (WEEKDAYS.indexOf(day) - weekdayOf(today) + 7) % 7;
  };
  return text
    .replace(DAY_AFTER_TOMORROW, () => spellDate(addDays(today, 2)))
    .replace(WEEKS_FROM, (_phrase, count: string | undefined, day: string) => {
      const weeks = count ? (COUNTS[count.toLowerCase()] ?? Number(count)) : 1;
      return spellDate(addDays(today, daysAhead(day.toLowerCase()) + 7 * weeks));
    });
}
