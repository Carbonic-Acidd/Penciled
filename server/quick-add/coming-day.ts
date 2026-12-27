import { addDays, daysBetween, weekdayOf } from '../../shared/time.js';
import { normalizeWords } from './parse-rule.js';

const WEEKDAYS = ['sun(?:day)?', 'mon(?:day)?', 'tue(?:s(?:day)?)?', 'wed(?:nesday)?', 'thu(?:r(?:s(?:day)?)?)?', 'fri(?:day)?', 'sat(?:urday)?'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const CHANGED = 'moved|pushed|changed|switched|shifted|rescheduled|postponed|delayed|wondering|thinking|hoping|planning|going|supposed';
const STILL_AHEAD = 'need|wed|red|speed|feed|bed|seed|planned|scheduled|booked|agreed|signed|invited|promised|decided|added|wanted|needed|advanced|guided';
const LOOKS_BACK = new RegExp([
  `(?:^\\s*|\\b(?:i|we)\\s+(?:just\\s+|already\\s+)?)(?!(?:${STILL_AHEAD}|${CHANGED})\\b)[a-z]+ed\\b`,
  '\\b(?:yesterday|ago|earlier|previous|went|did|ate|saw|took|ran|met|spent|bought|hung)\\b',
  `\\b(?:last|past)\\s+(?:week|month|night|${WEEKDAYS.join('|')})\\b`,
  '\\bhad\\b(?!\\s+to\\b)',
  `\\b(?:was|were)\\b(?!\\s+(?:\\w+\\s+)?(?:${CHANGED})\\b)`,
].join('|'), 'i');

const OWN_CLAUSE = /^\s*(?:add|put|schedule|i\s+have|i['’]?ve|i\s+got|got|there['’]?s)\b/i;
const SINCE_MONTH = new RegExp(`\\b(?:since|from|start\\w*)\\s+(?:in\\s+)?(?:${MONTHS.join('|')})`, 'i');

const names = (text: string, date: string) => new RegExp(`\\b${WEEKDAYS[weekdayOf(date)]}s?\\b`, 'i').test(text);

function spellsOut(text: string, date: string): boolean {
  const [, month, day] = date.split('-').map(Number);
  const name = `${MONTHS[month - 1]}[a-z]*`;
  return new RegExp(`\\b0?${day}(?:st|nd|rd|th)\\b|\\b0?${month}/0?${day}\\b|\\b${name}\\.?\\s+(?:the\\s+)?0?${day}\\b|\\b0?${day}\\s+(?:of\\s+)?${name}\\b`, 'i').test(text);
}

type Options = { repeatWeekdays?: number[]; clauseBefore?: string };

export function comingDay(date: string, sentences: string[], today: string, { repeatWeekdays = [], clauseBefore = '' }: Options = {}): string {
  if (date >= today) return date;
  const repeats = repeatWeekdays.length > 0;
  const texts = sentences.map(normalizeWords);
  const said = repeats ? texts[0] : texts.find((text) => names(text, date));
  if (said === undefined || LOOKS_BACK.test(said) || spellsOut(said, date)) return date;
  if (LOOKS_BACK.test(normalizeWords(clauseBefore)) && !OWN_CLAUSE.test(said)) return date;
  if (repeats) return SINCE_MONTH.test(said) ? date : today;
  return addDays(date, 7 * Math.ceil(daysBetween(date, today) / 7));
}
