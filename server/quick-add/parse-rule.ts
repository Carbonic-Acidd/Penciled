import * as chrono from 'chrono-node';
import { stripTrigger, type QuickAddParse } from '../../shared/quick-add.js';
import { utcToZoned } from '../../shared/time.js';

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5 };

const DURATION = /\bfor\s+(an?\s+hour\s+and\s+a\s+half|half\s+an?\s+hour|an?|one|two|three|four|five|six|\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)?\b/i;

function parseDuration(text: string): { minutes: number | null; rest: string } {
  const m = text.match(DURATION);
  if (!m) return { minutes: null, rest: text };
  const [whole, amountRaw, unitRaw = 'hours'] = m;
  const amount = amountRaw.toLowerCase();
  let minutes: number;
  if (/hour and a half/.test(amount)) minutes = 90;
  else if (/^half/.test(amount)) minutes = 30;
  else {
    const n = NUMBER_WORDS[amount] ?? Number(amount);
    minutes = /^m/i.test(unitRaw) ? n : n * 60;
  }
  if (!(minutes > 0)) return { minutes: null, rest: text };
  return { minutes: Math.round(minutes), rest: text.replace(whole, ' ') };
}

const COURSEWORK_WORDS: [RegExp, QuickAddParse['kind']][] = [
  [/\b(quiz|quizzes)\b/i, 'quiz'],
  [/\b(exam|midterm|final exam|final)\b/i, 'exam'],
  [/\b(project)\b/i, 'project'],
  [/\b(assignment|homework|hw|essay|problem set|pset|lab report|paper)\b/i, 'assignment'],
];

export function detectKind(text: string): QuickAddParse['kind'] {
  return COURSEWORK_WORDS.find(([re]) => re.test(text))?.[1] ?? 'event';
}

/** Rule-based parser (chrono-node). Used when no Gemini key is set, and in tests. */
export function parseRule(input: string, now: Date, tz: string): QuickAddParse {
  const text = stripTrigger(input).replace(/[.!]+$/, '');
  const { minutes, rest } = parseDuration(text);

  // chrono reads dates in the machine's zone, so give it a reference whose local fields are the user's wall time.
  const local = utcToZoned(now, tz);
  const [y, mo, d] = local.date.split('-').map(Number);
  const [hh, mm] = local.time.split(':').map(Number);
  const ref = new Date(y, mo - 1, d, hh, mm);
  const result = chrono.parse(rest, ref, { forwardDate: true })[0];

  let date: string | null = null;
  let time: string | null = null;
  let remaining = rest;
  if (result) {
    const s = result.start;
    const pad = (n: number) => String(n).padStart(2, '0');
    date = `${s.get('year')}-${pad(s.get('month')!)}-${pad(s.get('day')!)}`;
    if (s.isCertain('hour')) time = `${pad(s.get('hour')!)}:${pad(s.get('minute') ?? 0)}`;
    remaining = rest.slice(0, result.index) + ' ' + rest.slice(result.index + result.text.length);
  }
  let duration = minutes;
  if (!duration && result?.end && result.end.isCertain('hour')) {
    duration = Math.round((result.end.date().getTime() - result.start.date().getTime()) / 60_000) || null;
  }

  // The last "in X" / "at X" left after removing the date is the location.
  let location: string | null = null;
  const loc = remaining.match(/\s(?:in|at|@)\s+((?:(?!\s(?:in|at)\s).)+?)\s*$/i);
  if (loc) {
    location = loc[1].trim() || null;
    remaining = remaining.slice(0, loc.index);
  }

  let title = remaining.replace(/\s+/g, ' ').replace(/\s+(on|at|from|for|by|due)\s*$/i, '').trim();
  title = title.replace(/\s+(on|at|from|for|by|due)\s*$/i, '').trim() || text;
  title = title[0].toUpperCase() + title.slice(1);

  return { title, kind: detectKind(text), date, time, durationMinutes: duration, location };
}
