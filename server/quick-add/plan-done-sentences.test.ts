import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { normalizeTitle } from './learned-defaults.js';
import { parseRule, doneFallback } from './parse-rule.js';
import { chooseDone, prepareDone, type CurrentClass, type DoneCoursework, type DoneEvent } from './plan-done.js';

// A broad set of real-world done sentences (typos, shortenings, past and future dates, look-alike adds), on fixed data
// and a fixed clock (Thu Dec 17 2026, 9:30pm in New York). Each must mark exactly the expected item, or refuse.
const tz = 'America/New_York';
const now = new Date('2026-12-18T02:30:00Z');
const at = (date: string, time: string) => zonedToUtc(date, time, tz).toISOString();
const klass = (id: string, name: string, end_date: string, patterns: [number[], string, string][]): CurrentClass => ({
  id, name, start_date: '2026-09-08', end_date, patterns: patterns.map(([weekdays, start_time, end_time]) => ({ kind: 'meeting', weekdays, start_time, end_time })),
});
const classes = [
  klass('deq', 'MATH 2341 Differential Equations and Linear Algebra', '2026-12-23', [[[1, 3, 4], '08:00', '09:05']]),
  klass('stat', 'CIVE 2221 Statics', '2026-12-23', [[[2, 5], '09:50', '11:30']]),
  klass('phys', 'PHYS 1151 Physics for Engineering', '2026-12-23', [[[1, 3, 4], '13:35', '14:40'], [[2], '16:00', '17:40']]),
  klass('cs', 'CS 3500 Object-Oriented Design', '2027-01-26', [[[1, 4], '11:45', '13:25'], [[3], '14:50', '16:30']]),
  klass('la', 'MATH 2331 Linear Algebra', '2027-01-26', [[[1, 3, 4], '10:30', '11:35']]),
  klass('engw', 'ENGW 1111 First-Year Writing', '2027-01-26', [[[2, 5], '13:35', '15:15']]),
];
const work = (id: string, class_id: string, kind: string, title: string, due_at: string): DoneCoursework => ({ id, class_id, kind, title, due_at, is_completed: false });
// Exams and quizzes sit outside class time (7pm): one in a class meeting takes its place, and these sentences are about
// cancelling the class itself (that case is tested in plan-done.test.ts).
const coursework = [
  work('Design Problem 4', 'stat', 'assignment', 'Design Problem 4', at('2026-12-18', '23:59')),
  work('Design Problem 3', 'stat', 'assignment', 'Design Problem 3', at('2026-12-11', '23:59')),
  work('Homework 9', 'stat', 'assignment', 'Homework 9', at('2026-12-22', '23:59')),
  work('Final Project', 'stat', 'project', 'Final Project', at('2026-12-22', '23:59')),
  work('Problem Set 7', 'deq', 'assignment', 'Problem Set 7', at('2026-12-21', '23:59')),
  work('Problem Set 6', 'deq', 'assignment', 'Problem Set 6', at('2026-12-14', '23:59')),
  work('Midterm 2', 'deq', 'exam', 'Midterm 2', at('2026-12-16', '19:00')),
  work('Lab Report 3', 'phys', 'assignment', 'Lab Report 3', at('2026-12-17', '23:59')),
  work('Final exam', 'la', 'exam', 'Final exam', at('2027-01-06', '19:00')),
  work('Portfolio', 'engw', 'project', 'Portfolio', at('2026-12-27', '23:00')),
  work('Reflection essay', 'engw', 'assignment', 'Reflection essay', at('2026-12-14', '23:00')),
];
const event = (id: string, title: string, starts_at: string, more: Partial<DoneEvent> = {}): DoneEvent => ({
  id, title, starts_at, duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, is_completed: false, ...more,
});
const events = [
  event('dentist', 'Dentist', at('2026-12-21', '10:00')),
  event('barkada', 'Barkada practice', at('2026-11-17', '20:00'), { repeat: 'weekly', weekdays: [2, 6], duration_minutes: 90, repeat_until: '2027-01-16' }),
  event('gen1', 'Generate club meeting', at('2026-12-09', '19:00')),
  event('trip', 'Weekend trip', at('2026-12-22', '14:00'), { duration_minutes: 2880 }),
];

type Expect = { type: 'class' | 'event'; id: string; dates: string[] } | { type: 'coursework'; ids: string[] } | { status: number; re: RegExp } | 'add';
const cls = (id: string, ...dates: string[]): Expect => ({ type: 'class', id, dates });
const ev = (id: string, ...dates: string[]): Expect => ({ type: 'event', id, dates });
const cw = (...ids: string[]): Expect => ({ type: 'coursework', ids });
const err = (re: RegExp): Expect => ({ status: 422, re });
const add: Expect = 'add';

const T: [string, Expect][] = [
  // user's examples verbatim
  ['cancel my diff eq class for december 7th', cls('deq', '2026-12-07')],
  ['cancel my differnetial equations calss on monday', cls('deq', '2026-12-21')],
  ['cancel/mark as done my design problem 4 statics hw thirs friday', cw('Design Problem 4')],
  ['cancel my design problem 4 statics hw thirs friday', cw('Design Problem 4')],
  ['mark as done my design problem 4 statics hw thirs friday', cw('Design Problem 4')],
  // classes
  ['cancle my diferential equations class next monday', cls('deq', '2026-12-21')],
  ['no diff eq class dec 7', cls('deq', '2026-12-07')],
  ['diff eq class is off 12/7', cls('deq', '2026-12-07')],
  ['cancel diffeq class on 12/14', cls('deq', '2026-12-14')],
  ['class is off for diff eq on dec 16th', cls('deq', '2026-12-16')],
  ['cancel differential equation class next monday', cls('deq', '2026-12-21')],
  ['cancel math 2341 monday', cls('deq', '2026-12-21')],
  ['cancel my diff eq class', cls('deq', '2026-12-21')],
  ['cancel the diff eq class on thursday', cls('deq', '2026-12-17')],
  ['diff eq was canceled on the 7th', cls('deq', '2026-12-07')],
  ['skip lin alg on wednesday', cls('la', '2026-12-23')],
  ['cancel statcis class friday', cls('stat', '2026-12-18')],
  ['skip statics this friday', cls('stat', '2026-12-18')],
  ['statics is canceled tuesday', cls('stat', '2026-12-22')],
  ['my statics class got canceled on tuesday', cls('stat', '2026-12-15')],
  ['phys class canceled on the 7th', cls('phys', '2026-12-07')],
  ['no physics lab tuesday', cls('phys', '2026-12-22')],
  ['physics lecture yesterday was canceled', cls('phys', '2026-12-16')],
  ['cancel phys tomorrow', err(/doesn.t meet/)],
  ['canceled physcis calss dec 14', cls('phys', '2026-12-14')],
  ['no class monday', err(/./)],
  // coursework
  ['finished problem set 7', cw('Problem Set 7')],
  ['done with pset 7 for diff eq', cw('Problem Set 7')],
  ['submitted my diff eq homework', cw('Problem Set 7', 'Problem Set 6')],
  ['mark lab report 3 as done', cw('Lab Report 3')],
  ['finished my phys lab reprot', cw('Lab Report 3')],
  ['turned in design problem 4', cw('Design Problem 4')],
  ['done with statics dp4', cw('Design Problem 4')],
  ['mark as done my statics assignmnet due friday', cw('Design Problem 4')],
  ['finished statics homework 9', cw('Homework 9')],
  ['submitted statics hw 9', cw('Homework 9')],
  ['completed the final project for statics', cw('Final Project')],
  ['mark midterm 2 as done', cw('Midterm 2')],
  ['mark as done my diff eq midterm', cw('Midterm 2')],
  ['finished design problem 3', cw('Design Problem 3')],
  ['finished diff eq pset 6', cw('Problem Set 6')],
  ['cancel my desing problm 4', cw('Design Problem 4')],
  ['done with lin alg problem set 7', cw('Problem Set 7')],
  // events
  ['cancel barkada practice saturday', ev('barkada', '2026-12-19')],
  ['barkada practice is canceled tuesday', ev('barkada', '2026-12-22')],
  ['no barkada this saturday', ev('barkada', '2026-12-19')],
  ['cancel my dentist appointment', ev('dentist', '2026-12-21')],
  ['cancel dentist monday', ev('dentist', '2026-12-21')],
  // negatives
  ['cancel my orthodontist visit', err(/./)],
  ['cancel my chemistry class monday', err(/./)],
  ['cancel my biology lab tomorrow', err(/./)],
  ['finished problem set 12', err(/./)],
  ['cancel', err(/./)],
  ['mark as done', err(/./)],
  ['asdf qwer', err(/./)],
  ['uhh', err(/./)],
  ['blorp zing', err(/./)],
  ['Generate club meeting tomorrow 7pm', add],
  ["Mark's birthday party saturday", add],
  ['Cancer research talk friday 4pm', add],
  ['Canal walk sunday 2pm', add],
  ['Statics review session tomorrow 5pm', add],
  ['Statics homework 10 due tuesday', add],
  // round 2 probes
  ['cancel diff eq on monday', cls('deq', '2026-12-21')],
  ['cancel phys monday', cls('phys', '2026-12-21')],
  ['cancel diffeq monday', cls('deq', '2026-12-21')],
  ['cancel my diff eq class for dec 7th', cls('deq', '2026-12-07')],
  ['cancel diff eq class on the 7th', cls('deq', '2026-12-07')],
  ['cancel physics on the 14th', cls('phys', '2026-12-14')],
  ['differential equations class canceled yesterday', cls('deq', '2026-12-16')],
  ['cancel linear algebra friday', err(/doesn.t meet/)],
  ['skip diff eq tomorrow', err(/doesn.t meet/)],
  ['cancel my diff eq class on december 25', err(/./)],
  ['cancel my statics hw due friday', cw('Design Problem 4')],
  ['finished homework 9', cw('Homework 9')],
  ['mark the dentist as done', ev('dentist', '2026-12-21')],
  ['dentist appt cancelled', ev('dentist', '2026-12-21')],
  ['mark midterm as done', cw('Midterm 2')],
  ['finished midterm 2', cw('Midterm 2')],
  ['done with my statics final project', cw('Final Project')],
  ['handed in lab report 3', cw('Lab Report 3')],
  ['turned in my statics design problem 4', cw('Design Problem 4')],
  ['check off design problem 4', cw('Design Problem 4')],
  ['Mark as done problem set 7 for diff eq', cw('Problem Set 7')],
  ['cancel ps7', cw('Problem Set 7')],
  ['cancel barkada sat', ev('barkada', '2026-12-19')],
  ['finished problem set 8', err(/./)],
  ['finished design problem 9', err(/./)],
  ['cancel netflix subscription', err(/./)],
  ['done', err(/./)],
  ['Lunch with Mark tomorrow noon', add],
  ['Marketing club meeting thursday 6pm', add],
  ['Skip day party saturday', add],
  ['Study session without laptop before lab tomorrow 4pm', add],
  ['No Shave November kickoff friday 6pm', add],
  ['no class monday', err(/classes meet on Mon, Dec 21/)],
  ['finished homework', cw('Homework 9')],
  ['no gym tomorrow', err(/Couldn.t find/)],
  ['skip day', err(/./)],
  ['no barkada saturday', ev('barkada', '2026-12-19')],
  ['skipping barkada practice tuesday', ev('barkada', '2026-12-22')],
  ['party on the 7th 8pm', add],
  ['Dentist', add],
  ['Generate club meeting', add],
  ['cancel chess club', err(/./)],
  ['finished my history essay', err(/./)],
  ['finished physics homework', cw('Lab Report 3')],
  ['finished chemistry homework', err(/./)],
  ['cancel lunch with jake', err(/./)],
  ['submitted lab report 4', err(/./)],
  ['turned in the final project', cw('Final Project')],
  ['done with homework 9 for statics', cw('Homework 9')],
  ['mark the midterm done', cw('Midterm 2')],
  ['cancel my physics for engineering lab tuesday', cls('phys', '2026-12-22')],
];

/** What the endpoint does with a sentence, minus the database: unclear, add, or the done pick (or its refusal). */
function run(text: string): { outcome: 'unclear' | 'add' } | { outcome: 'done'; type: string; id: string; date: string } | { outcome: 'error'; status: number; message: string } {
  let parsed = parseRule(text, now, tz);
  if (parsed.intent === 'done') {
    try {
      const pick = chooseDone({ ...prepareDone(text, parsed, parsed, classes, tz, now), coursework, events, completions: [] });
      return { outcome: 'done', type: pick.type, id: pick.id, date: pick.date };
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      const asAdd = e.message.startsWith('Couldn’t find') ? doneFallback(text, now, tz) : null;
      if (!asAdd) return { outcome: 'error', status: e.status, message: e.message };
      parsed = asAdd;
    }
  }
  // planQuickAdd's rule-parser refusal: no day, time or place, and no past event of that name to learn from.
  const known = events.some((e) => normalizeTitle(e.title) === normalizeTitle(parsed.title));
  if (parsed.intent === 'unclear' || (!parsed.date && !parsed.time && !parsed.location && !known)) return { outcome: 'unclear' };
  return { outcome: 'add' };
}

describe('quick add done: real-world sentences', () => {
  it.each(T)('%s', (text, expected) => {
    const got = run(text);
    if (expected === 'add') {
      expect(got.outcome).toBe('add');
    } else if ('status' in expected) {
      expect(['error', 'unclear']).toContain(got.outcome);
      if (got.outcome === 'error') expect(got.message).toMatch(expected.re);
    } else if (expected.type === 'coursework') {
      expect(got).toMatchObject({ outcome: 'done', type: 'coursework' });
      expect(expected.ids).toContain((got as { id: string }).id);
    } else {
      expect(got).toMatchObject({ outcome: 'done', type: expected.type, id: expected.id });
      expect(expected.dates).toContain((got as { date: string }).date);
    }
  });
});
