import { describe, expect, it } from 'vitest';
import { anchorFor, heavyWeeks, pickSemester, semesterWeeks, stepSemester, weekDates, weekLoad, type DueRow, type Semester, type Week } from './semester-weeks';

const NY = 'America/New_York';
const term = (id: string, start_date: string, end_date: string): Semester => ({ id, name: id, start_date, end_date });
const spring = term('spring', '2026-01-07', '2026-04-24');
const fall = term('fall', '2026-09-09', '2026-12-18');
const next = term('next', '2027-01-06', '2027-04-23');
const all = [fall, next, spring];

const row = (due_at: string, type: DueRow['type'] = 'assignment', done = false): DueRow => ({ id: `${type}-${due_at}`, type, title: type, due_at, done, color: '#000000' });

describe('weekLoad', () => {
  it('weighs exam 4, project 3, quiz 2, assignment 1', () => {
    expect(weekLoad([{ type: 'exam', done: false }])).toBe(4);
    expect(weekLoad([{ type: 'project', done: false }])).toBe(3);
    expect(weekLoad([{ type: 'quiz', done: false }])).toBe(2);
    expect(weekLoad([{ type: 'assignment', done: false }])).toBe(1);
  });
  it('counts unfinished work only', () => {
    expect(weekLoad([{ type: 'exam', done: true }, { type: 'quiz', done: false }])).toBe(2);
  });
});

describe('heavyWeeks', () => {
  const week = (start: string, ...types: DueRow['type'][]): Week => ({ start, from: start, to: start, items: types.map((type, n) => ({ ...row(`${start}T12:00:00Z`, type), id: `${start}-${n}`, date: start })) });
  it('needs a load of at least 6', () => {
    expect(heavyWeeks([week('a', 'exam', 'assignment'), week('b', 'assignment')])).toEqual(new Set());
  });
  it('needs 1.5 times the average of the weeks with anything due, ignoring empty ones', () => {
    expect(heavyWeeks([week('a', 'exam', 'quiz'), week('b', 'exam', 'quiz'), week('c')])).toEqual(new Set());
    expect(heavyWeeks([week('a', 'exam', 'exam', 'quiz'), week('b', 'assignment'), week('c')])).toEqual(new Set(['a']));
  });
  it('keeps the top three by load, the earlier one first on a tie', () => {
    const quiet = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8'].map((s) => week(s, 'assignment'));
    const weeks = [week('a', 'exam', 'quiz'), week('b', 'exam', 'exam'), week('c', 'exam', 'quiz'), week('d', 'exam', 'quiz'), ...quiet];
    expect([...heavyWeeks(weeks)]).toEqual(['b', 'a', 'c']);
  });
});

describe('semesterWeeks', () => {
  it('runs Sunday to Saturday from the first day through the last, clipped to the semester', () => {
    const weeks = semesterWeeks(fall, [], NY);
    expect(weeks[0]).toEqual({ start: '2026-09-06', from: '2026-09-09', to: '2026-09-12', items: [] });
    expect(weeks[1]).toEqual({ start: '2026-09-13', from: '2026-09-13', to: '2026-09-19', items: [] });
    expect(weeks.at(-1)).toEqual({ start: '2026-12-13', from: '2026-12-13', to: '2026-12-18', items: [] });
    expect(weeks).toHaveLength(15);
  });
  it('keeps 11:59pm work on its own day and week across the clocks going back', () => {
    const late = [row('2026-11-01T03:59:00Z'), row('2026-11-02T04:59:00Z'), row('2026-11-08T04:59:00Z'), row('2026-11-08T05:00:00Z')];
    const weeks = semesterWeeks(fall, late, NY).filter((w) => w.items.length);
    expect(weeks.map((w) => [w.start, w.items.map((i) => i.date)])).toEqual([
      ['2026-10-25', ['2026-10-31']],
      ['2026-11-01', ['2026-11-01', '2026-11-07']],
      ['2026-11-08', ['2026-11-08']],
    ]);
  });
  it('keeps 11:59pm work on its own week across the clocks going forward', () => {
    const weeks = semesterWeeks(spring, [row('2026-03-08T04:59:00Z'), row('2026-03-09T03:59:00Z'), row('2026-03-15T03:59:00Z')], NY).filter((w) => w.items.length);
    expect(weeks.map((w) => [w.start, w.items.map((i) => i.date)])).toEqual([
      ['2026-03-01', ['2026-03-07']],
      ['2026-03-08', ['2026-03-08', '2026-03-14']],
    ]);
  });
  it('leaves out work due before the first day or after the last, and sorts by due time', () => {
    const weeks = semesterWeeks(fall, [row('2026-09-09T03:59:00Z'), row('2026-12-19T12:00:00Z'), row('2026-09-11T20:00:00Z', 'exam'), row('2026-09-10T20:00:00Z', 'quiz')], NY);
    expect(weeks.flatMap((w) => w.items.map((i) => i.type))).toEqual(['quiz', 'exam']);
  });
});

describe('weekDates', () => {
  it('names the month once, or twice across months, and a single day alone', () => {
    expect(weekDates('2026-10-04', '2026-10-10')).toBe('Oct 4 – 10');
    expect(weekDates('2026-09-27', '2026-10-03')).toBe('Sep 27 – Oct 3');
    expect(weekDates('2027-01-02', '2027-01-02')).toBe('Jan 2');
  });
});

describe('pickSemester', () => {
  it('takes the semester under way, first and last days included', () => {
    expect(pickSemester(all, '2026-09-09')).toBe(fall);
    expect(pickSemester(all, '2026-12-18')).toBe(fall);
  });
  it('takes the next one between semesters, and the last one when none is ahead', () => {
    expect(pickSemester(all, '2026-12-26')).toBe(next);
    expect(pickSemester(all, '2027-06-01')).toBe(next);
    expect(pickSemester([], '2026-12-26')).toBeUndefined();
  });
});

describe('stepSemester', () => {
  it('steps by start date and stops at both ends', () => {
    expect(stepSemester(all, '2026-10-01', -1, '2026-10-01')).toBe('2026-01-07');
    expect(stepSemester(all, '2026-10-01', 1, '2026-10-01')).toBe('2027-01-06');
    expect(stepSemester(all, '2026-02-01', -1, '2026-10-01')).toBe('2026-02-01');
    expect(stepSemester(all, '2027-02-01', 1, '2026-10-01')).toBe('2027-02-01');
    expect(stepSemester([], '2026-10-01', 1, '2026-10-01')).toBe('2026-10-01');
  });
  it('lands on today when today picks that semester', () => {
    expect(stepSemester(all, '2026-02-01', 1, '2026-10-01')).toBe('2026-10-01');
  });
  it('steps past a semester whose every day belongs to others instead of getting stuck', () => {
    const terms = [term('first', '2026-05-05', '2026-06-26'), term('whole', '2026-05-05', '2026-08-15'), term('second', '2026-06-27', '2026-08-15'), term('autumn', '2026-09-09', '2026-12-18')];
    const walk = (from: string, dir: 1 | -1) => {
      const seen = [pickSemester(terms, from)!.id];
      for (let at = from, to = stepSemester(terms, at, dir, '2025-01-01'); to !== at; at = to, to = stepSemester(terms, at, dir, '2025-01-01')) seen.push(pickSemester(terms, to)!.id);
      return seen;
    };
    expect(walk('2026-06-01', 1)).toEqual(['first', 'second', 'autumn']);
    expect(walk('2026-10-01', -1)).toEqual(['autumn', 'second', 'first']);
    const twins = [term('a', '2026-05-05', '2026-08-15'), term('b', '2026-05-05', '2026-08-15'), term('autumn', '2026-09-09', '2026-12-18')];
    expect(pickSemester(twins, stepSemester(twins, '2026-06-01', 1, '2025-01-01'))!.id).toBe('autumn');
  });
  it('reaches every semester when two start on the same day or one sits inside another', () => {
    const half = term('half', '2026-05-05', '2026-06-20');
    const full = term('full', '2026-05-05', '2026-08-15');
    const summer = [half, full];
    for (const s of summer) expect(pickSemester(summer, anchorFor(summer, s))).toBe(s);
    expect(stepSemester(summer, anchorFor(summer, half), 1, '2026-01-01')).toBe(anchorFor(summer, full));
  });
});
