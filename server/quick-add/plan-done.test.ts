import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { parseRule } from './parse-rule.js';
import { chooseDone, prepareDone, type CurrentClass, type DoneCompletion, type DoneCoursework, type DoneEvent } from './plan-done.js';

const tz = 'America/New_York';
const now = new Date('2026-12-18T15:00:00Z'); // Fri Dec 18, 10am in New York
const at = (date: string, time: string) => zonedToUtc(date, time, tz).toISOString();
const cls = (id: string, name: string, weekdays: number[], start_time: string, end_date = '2027-01-27'): CurrentClass => ({
  id, name, start_date: '2026-09-01', end_date,
  patterns: [{ kind: 'meeting', weekdays, start_time, end_time: `${String(Number(start_time.slice(0, 2)) + 1).padStart(2, '0')}:05` }],
});
const classes = [
  cls('cs', 'CS 3500 Object-Oriented Design', [1, 3, 4], '09:00'),
  cls('la', 'MATH 2331 Linear Algebra', [1, 3, 4], '10:30'),
  cls('de', 'MATH 2341 Differential Equations and Linear Algebra', [1, 4], '08:00'),
  cls('st', 'CIVE 2221 Statics', [2, 5], '08:30'),
  cls('ph', 'PHYS 1151 Physics', [1, 3, 5], '07:00'),
  cls('engw', 'ENGW 1111 First-Year Writing', [2, 5], '09:30'),
];
const cw = (id: string, class_id: string, kind: string, title: string, due_at: string, is_completed = false): DoneCoursework => ({ id, class_id, kind, title, due_at, is_completed });
const coursework = [
  cw('dp4', 'st', 'assignment', 'Design Problem 4', at('2026-12-18', '23:59')),
  cw('dp3', 'st', 'assignment', 'Design Problem 3', at('2026-12-11', '23:59'), true),
  cw('ps7', 'la', 'assignment', 'Problem Set 7', at('2026-12-21', '23:59')),
  cw('final', 'la', 'exam', 'Final exam', at('2027-01-07', '10:00')),
  cw('essay', 'engw', 'assignment', 'Reflection essay', at('2026-12-15', '23:59')),
  cw('portfolio', 'engw', 'project', 'Portfolio', at('2026-12-28', '23:59')),
];
const ev = (id: string, title: string, starts_at: string, more: Partial<DoneEvent> = {}): DoneEvent => ({
  id, title, starts_at, duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, is_completed: false, ...more,
});
const events = [
  ev('pclub', 'Physics club', at('2026-11-20', '18:00'), { repeat: 'weekly', weekdays: [5] }),
  ev('barkada', 'Barkada practice', at('2026-11-17', '20:00'), { repeat: 'weekly', weekdays: [2, 6], duration_minutes: 90 }),
  ev('generate', 'Generate club meeting', at('2026-12-16', '19:00')),
  ev('lunch', 'Lunch with Sam', at('2026-12-19', '12:00')),
];

function plan(text: string, completions: DoneCompletion[] = []) {
  const parsed = parseRule(text, now, tz);
  expect(parsed.intent).toBe('done');
  return chooseDone({ ...prepareDone(text, parsed, parsed, classes, tz, now), coursework, events, completions });
}
const fails = (text: string) => {
  try {
    plan(text);
  } catch (e) {
    expect(e).toBeInstanceOf(HttpError);
    return { status: (e as HttpError).status, message: (e as Error).message };
  }
  throw new Error(`"${text}" matched something`);
};

describe('chooseDone (rule parser)', () => {
  it('cancels a class on a past date said without a year', () => {
    expect(plan('cancel my diff eq class for december 7th')).toMatchObject({ type: 'class', id: 'de', date: '2026-12-07', perOccurrence: true });
    expect(plan('cancel DELA class 12/7')).toMatchObject({ type: 'class', id: 'de', date: '2026-12-07' });
  });

  it('reads misspelled class names and "calss"', () => {
    expect(plan('cancel my differnetial equations calss on monday')).toMatchObject({ type: 'class', id: 'de', date: '2026-12-21' });
    expect(plan('cancle my statcs class tuesday')).toMatchObject({ type: 'class', id: 'st', date: '2026-12-22' });
    expect(plan('lienar algebra lecture canceled wednesday')).toMatchObject({ type: 'class', id: 'la', date: '2026-12-23' });
  });

  it('prefers the coming weekday, or the one just gone in the past tense, or whichever the class meets', () => {
    expect(plan('no diff eq class monday')).toMatchObject({ id: 'de', date: '2026-12-21' });
    expect(plan('diff eq class was canceled on monday')).toMatchObject({ id: 'de', date: '2026-12-14' });
    // The coming Monday is already done: say so instead of quietly canceling last Monday.
    expect(() => plan('no diff eq class monday', [{ class_id: 'de', event_id: null, occurrence_date: '2026-12-21', occurrence_time: '08:00:00' }])).not.toThrow();
    expect(plan('no diff eq class monday', [{ class_id: 'de', event_id: null, occurrence_date: '2026-12-21', occurrence_time: '08:00:00' }])).toMatchObject({ date: '2026-12-21', done: true, times: ['08:00'] });
  });

  it('marks coursework done by title words, class, kind and number', () => {
    expect(plan('cancel/mark as done my design problem 4 statics hw this friday')).toMatchObject({ type: 'coursework', id: 'dp4', perOccurrence: false });
    expect(plan('mark as done design prob #4')).toMatchObject({ id: 'dp4' });
    expect(plan('statics hw 4 done')).toMatchObject({ id: 'dp4' });
    expect(plan('finished statics homework')).toMatchObject({ id: 'dp4' });
    expect(plan('mark lin alg hw done')).toMatchObject({ type: 'coursework', id: 'ps7' });
    expect(plan('lin alg pset done')).toMatchObject({ id: 'ps7' });
    expect(plan('submitted my reflection esay')).toMatchObject({ id: 'essay' });
    expect(plan("I'm done with the portfolio project")).toMatchObject({ id: 'portfolio' });
    // Design Problem 3 is already done; "3" never picks problem 4.
    expect(plan('design problem 3 done')).toMatchObject({ id: 'dp3', done: true });
    // A number nothing has is never another item's.
    expect(fails('design problem 9 done')).toEqual({ status: 422, message: 'Couldn’t find Design problem 9 to mark done.' });
  });

  it('takes the user’s own wording, typos and all', () => {
    expect(plan('cancel/mark as done my design problem 4 statics hw thirs friday')).toMatchObject({ id: 'dp4' });
    expect(plan('cancel my diff eq calss dec 7')).toMatchObject({ type: 'class', id: 'de', date: '2026-12-07' });
    expect(plan('mark my desgin problem four statics homework as complete')).toMatchObject({ id: 'dp4' });
    expect(plan('statics design prob 4 is done')).toMatchObject({ id: 'dp4' });
  });

  it('"cancel class <day>" with no class named: only when exactly one class meets that day', () => {
    // Statics and ENGW both meet Tuesdays.
    expect(fails('cancel class tuesday')).toEqual({ status: 422, message: '2 classes meet on Tue, Dec 22, so nothing was marked done. Say which one.' });
    const text = 'cancel class tuesday';
    const parsed = parseRule(text, now, tz);
    const onlyStatics = classes.filter((c) => c.id !== 'engw');
    expect(chooseDone({ ...prepareDone(text, parsed, parsed, onlyStatics, tz, now), coursework, events, completions: [] })).toMatchObject({ type: 'class', id: 'st', date: '2026-12-22' });
  });

  it('finds the class by acronym or with no day said', () => {
    expect(plan('no OOD lecture monday')).toMatchObject({ type: 'class', id: 'cs', date: '2026-12-21' });
    // Statics met at 8:30 this morning and it is 10am: the next meeting is Tuesday.
    expect(plan('skip statics class')).toMatchObject({ type: 'class', id: 'st', date: '2026-12-22' });
    expect(plan('statics class got canceled')).toMatchObject({ type: 'class', id: 'st', date: '2026-12-18' });
  });

  it('prefers a same-named event over the class', () => {
    expect(plan('Physics club canceled')).toMatchObject({ type: 'event', id: 'pclub', date: '2026-12-18', perOccurrence: true });
    expect(plan('no barkada practice tomorrow')).toMatchObject({ type: 'event', id: 'barkada', date: '2026-12-19' });
    expect(plan('cancel lunch saturday')).toMatchObject({ type: 'event', id: 'lunch' });
    expect(plan('physics canceled friday')).toMatchObject({ type: 'class', id: 'ph', date: '2026-12-18' });
  });

  it('says the class doesn’t meet rather than guessing another day', () => {
    expect(fails('no OOD lecture tomorrow')).toEqual({ status: 422, message: 'CS\u00a03500 doesn’t meet on Sat, Dec 19, so nothing was marked done.' });
  });

  it('refuses when nothing plausible matches', () => {
    expect(fails('cancel my dentist appointment')).toEqual({ status: 422, message: 'Couldn’t find Dentist appointment to mark done.' });
    // Shares only "club" with Generate club meeting.
    expect(fails('cancel chess club')).toMatchObject({ status: 422 });
    // Only "essay" is shared, and "history" is unexplained: not the Reflection essay.
    expect(fails('finished my history essay')).toMatchObject({ status: 422 });
    // Physics has no homework: never the Physics class instead.
    expect(fails('finished physics homework')).toMatchObject({ status: 422 });
  });

  it('absorbs a Gemini slip: kind "event" for homework, a far-future date, a dropped class', () => {
    const text = 'cancel my diff eq class for december 7th';
    const rule = parseRule(text, now, tz);
    const gemini = { ...rule, date: '2027-12-07', classId: null };
    expect(chooseDone({ ...prepareDone(text, gemini, rule, classes, tz, now), coursework, events, completions: [] })).toMatchObject({ id: 'de', date: '2026-12-07' });
    const hw = 'mark as done my design problem 4 statics hw';
    const geminiHw = { ...parseRule(hw, now, tz), kind: 'event' as const, title: 'Design problem four' };
    expect(chooseDone({ ...prepareDone(hw, geminiHw, parseRule(hw, now, tz), classes, tz, now), coursework, events, completions: [] })).toMatchObject({ id: 'dp4' });
  });

  it('a class that meets twice a day: a day said marks both meetings, no day just the next one', () => {
    // Statics also meets at 2pm on Tuesdays and Fridays; it is 10am Friday, after the 8:30 meeting.
    const twice = classes.map((c) => (c.id === 'st' ? { ...c, patterns: [...c.patterns, { kind: 'meeting', weekdays: [2, 5], start_time: '14:00', end_time: '15:05' }] } : c));
    const pick = (text: string, completions: DoneCompletion[] = []) => {
      const parsed = parseRule(text, now, tz);
      return chooseDone({ ...prepareDone(text, parsed, parsed, twice, tz, now), coursework, events, completions });
    };
    expect(pick('statics class canceled tuesday')).toMatchObject({ id: 'st', date: '2026-12-22', times: ['08:30', '14:00'], done: false });
    expect(pick('skip statics class')).toMatchObject({ id: 'st', date: '2026-12-18', times: ['14:00'] });
    // One of the two meetings done already: the day isn't done yet.
    const morning = [{ class_id: 'st', event_id: null, occurrence_date: '2026-12-22', occurrence_time: '08:30:00' }];
    expect(pick('statics class canceled tuesday', morning)).toMatchObject({ done: false });
  });

  it('skips a meeting an exam or quiz took the place of', () => {
    const twice = classes.map((c) => (c.id === 'st' ? { ...c, patterns: [...c.patterns, { kind: 'meeting', weekdays: [2, 5], start_time: '14:00', end_time: '15:05' }] } : c));
    const pick = (text: string, extra: typeof coursework) => {
      const parsed = parseRule(text, now, tz);
      return chooseDone({ ...prepareDone(text, parsed, parsed, twice, tz, now), coursework: [...coursework, ...extra], events, completions: [] });
    };
    // A quiz in Tuesday's 2pm meeting: "canceled Tuesday" marks only the morning one.
    const lab = cw('q1', 'st', 'quiz', 'Quiz 4', at('2026-12-22', '14:00'));
    expect(pick('statics class canceled tuesday', [lab])).toMatchObject({ id: 'st', times: ['08:30'], startsAt: at('2026-12-22', '08:30') });
    // Today's 2pm meeting is an exam: with no day said, the next meeting left is Tuesday morning.
    const exam = { ...cw('x1', 'st', 'exam', 'Midterm', at('2026-12-18', '14:00')), duration_minutes: 65 };
    expect(pick('skip statics class', [exam])).toMatchObject({ id: 'st', date: '2026-12-22', times: ['08:30'] });
    // Both of Tuesday's meetings are exams: nothing to cancel, and it says why.
    const both = [lab, { ...cw('x2', 'st', 'exam', 'Lab practical', at('2026-12-22', '08:30')), duration_minutes: 60 }];
    expect(() => pick('statics class canceled tuesday', both)).toThrow(/has (Quiz 4|Lab practical) in place of class on Tue/);
  });
});
