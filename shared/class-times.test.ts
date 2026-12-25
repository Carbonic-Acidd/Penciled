import { describe, expect, it } from 'vitest';
import { followMeetings, movedTests, patternWrites, rekeyCompletions, type Pattern } from './class-times.js';
import { zonedToUtc } from './time.js';

const TZ = 'America/New_York';
const row = (id: string, weekdays: number[], start_time: string, end_time = `${String(Number(start_time.slice(0, 2)) + 1).padStart(2, '0')}:00`): Pattern =>
  ({ id, class_id: 'c1', kind: 'meeting', weekdays, start_time, end_time, location: null });

describe('followMeetings', () => {
  const after = (before: Pattern[], now: Pattern[], weekday: number, time: string) => followMeetings(before, now)(weekday, time)?.start_time;

  it('follows a time change in the same row, on the weekdays it keeps', () => {
    expect(after([row('a', [1, 3], '10:00:00')], [row('a', [1], '11:30')], 1, '10:00')).toBe('11:30');
    expect(after([row('a', [1, 3], '10:00')], [row('a', [1], '11:30')], 3, '10:00')).toBeUndefined();
  });

  it('follows a weekday split out into its own row', () => {
    const before = [row('a', [1, 3], '10:00')];
    const now = [row('a', [3], '10:00'), row('b', [1], '14:00')];
    expect(after(before, now, 1, '10:00')).toBe('14:00');
    expect(after(before, now, 3, '10:00')).toBe('10:00');
  });

  it('follows a weekday given to another row, and a row removed and added again', () => {
    expect(after([row('a', [1], '10:00'), row('b', [3], '12:00')], [row('b', [1, 3], '12:00')], 1, '10:00')).toBe('12:00');
    expect(after([row('a', [1], '10:00')], [row('b', [1], '15:00')], 1, '10:00')).toBe('15:00');
  });

  it('a new meeting beside one that stays takes nothing from it', () => {
    expect(after([row('a', [1], '10:00')], [row('a', [1], '10:00'), row('b', [1], '14:00')], 1, '10:00')).toBe('10:00');
  });

  it('several meetings split out on one day keep their order, and one that is dropped is not mistaken for one that moved', () => {
    const two = [row('a', [1, 3], '09:00'), row('b', [1, 3], '10:00')];
    const split = [row('a', [3], '09:00'), row('b', [3], '10:00'), row('c', [1], '10:00'), row('d', [1], '11:00')];
    expect(after(two, split, 1, '09:00')).toBe('10:00');
    expect(after(two, split, 1, '10:00')).toBe('11:00');
    const oneLeft = [row('c', [1], '15:00')];
    const lectureAndLab = [row('a', [1], '09:00'), row('b', [1], '14:00')];
    expect(after(lectureAndLab, oneLeft, 1, '14:00')).toBe('15:00');
    expect(after(lectureAndLab, oneLeft, 1, '09:00')).toBeUndefined();
  });

  it('office hours are never where a class moved to', () => {
    expect(after([row('a', [1], '10:00')], [{ ...row('b', [1], '14:00'), kind: 'office_hours' }], 1, '10:00')).toBeUndefined();
  });
});

describe('rekeyCompletions', () => {
  const done = (id: string, occurrence_date: string, occurrence_time: string) => ({ id, occurrence_date, occurrence_time });

  it('moves a meeting’s done dates to its new start time, on the weekdays it still meets', () => {
    const rows = [done('mon', '2026-03-09', '10:00:00'), done('wed', '2026-03-11', '10:00:00'), done('fri', '2026-03-13', '14:00:00')];
    const before = [row('a', [1, 3], '10:00:00'), row('b', [5], '14:00:00')];
    expect(rekeyCompletions(followMeetings(before, [row('a', [1], '11:30'), row('b', [5], '14:00')]), rows)).toEqual([{ to: '11:30', ids: ['mon'] }]);
  });

  it('moves the done dates of a weekday split out into its own row', () => {
    const rows = [done('mon', '2026-03-09', '10:00:00'), done('wed', '2026-03-11', '10:00:00')];
    expect(rekeyCompletions(followMeetings([row('a', [1, 3], '10:00:00')], [row('a', [3], '10:00'), row('b', [1], '14:00')]), rows)).toEqual([{ to: '14:00', ids: ['mon'] }]);
  });

  it('two same-day meetings shift together', () => {
    const rows = [done('nine', '2026-03-09', '09:00:00'), done('ten', '2026-03-09', '10:00:00')];
    const follow = followMeetings([row('a', [1], '09:00'), row('b', [1], '10:00')], [row('a', [1], '10:00'), row('b', [1], '11:00')]);
    expect(rekeyCompletions(follow, rows)).toEqual([{ to: '11:00', ids: ['ten'] }, { to: '10:00', ids: ['nine'] }]);
  });

  it('target already taken', () => {
    const rows = [done('lecture', '2026-03-09', '10:00:00'), done('left', '2026-03-09', '11:00:00')];
    expect(rekeyCompletions(followMeetings([row('a', [1], '10:00')], [row('a', [1], '11:00')]), rows)).toEqual([]);
  });

  it('only the lab moves', () => {
    const rows = [done('lecture', '2026-03-09', '10:00:00'), done('lab', '2026-03-09', '14:00:00')];
    const follow = followMeetings([row('a', [1], '10:00'), row('b', [1], '14:00')], [row('a', [1], '10:00'), row('b', [1], '09:00'), row('c', [1], '15:00')]);
    expect(rekeyCompletions(follow, rows)).toEqual([{ to: '09:00', ids: ['lab'] }]);
  });

  it('a save tried again moves each mark from where it first was, even to a time changed since', () => {
    const origins = new Map([['nine 10:00', '09:00']]);
    const rows = [done('nine', '2026-03-09', '10:00:00'), done('ten', '2026-03-16', '10:00:00')];
    const before = [row('a', [1], '09:00'), row('b', [1], '10:00')];
    expect(rekeyCompletions(followMeetings(before, [row('a', [1], '10:00'), row('b', [1], '11:00')]), rows, origins)).toEqual([{ to: '11:00', ids: ['ten'] }]);
    expect(rekeyCompletions(followMeetings(before, [row('a', [1], '08:00'), row('b', [1], '10:00')]), rows, origins)).toEqual([{ to: '08:00', ids: ['nine'] }]);
  });
});

describe('movedTests', () => {
  const cls = (patterns: Pattern[], end_date = '2026-12-20') => ({ id: 'c1', start_date: '2026-01-05', end_date, patterns });
  const work = (id: string, kind: string, date: string, time: string, duration_minutes: number | null = null) =>
    ({ id, class_id: 'c1', kind, due_at: zonedToUtc(date, time, TZ).toISOString(), duration_minutes });
  const at = (date: string, time: string) => zonedToUtc(date, time, TZ).toISOString();
  const before = cls([row('a', [1, 3], '10:00:00', '11:05:00')]);
  const later = cls([row('a', [1, 3], '13:00', '14:40')]);

  it('a quiz and an exam in a meeting follow it to its new time, and the exam takes its new length', () => {
    expect(movedTests(before, later, [work('q', 'quiz', '2026-03-09', '10:00'), work('e', 'exam', '2026-03-11', '10:00', 65)], TZ)).toEqual([
      { id: 'q', due_at: at('2026-03-09', '13:00'), duration_minutes: null },
      { id: 'e', due_at: at('2026-03-11', '13:00'), duration_minutes: 100 },
    ]);
  });

  it('keeps the wall-clock time on both sides of a daylight-saving change', () => {
    const moved = movedTests(before, later, [work('winter', 'quiz', '2026-03-04', '10:00'), work('summer', 'quiz', '2026-03-09', '10:00')], TZ);
    expect(moved.map((m) => m.due_at)).toEqual(['2026-03-04T18:00:00.000Z', '2026-03-09T17:00:00.000Z']);
  });

  it('follows a weekday split out into its own row, and leaves the other weekday', () => {
    const split = cls([row('a', [3], '10:00', '11:05'), row('b', [1], '14:00', '15:00')]);
    expect(movedTests(before, split, [work('mon', 'quiz', '2026-03-09', '10:00'), work('wed', 'quiz', '2026-03-11', '10:20')], TZ)).toEqual([
      { id: 'mon', due_at: at('2026-03-09', '14:00'), duration_minutes: null },
    ]);
  });

  it('leaves an exam outside class, an assignment, and an exam whose meeting is gone', () => {
    const rows = [work('evening', 'exam', '2026-03-09', '19:00', 120), work('essay', 'assignment', '2026-03-09', '10:00'), work('final', 'exam', '2026-03-10', '10:00', 120)];
    expect(movedTests(before, later, rows, TZ)).toEqual([]);
    expect(movedTests(before, cls([row('a', [3], '13:00')]), [work('mon', 'exam', '2026-03-09', '10:00', 65)], TZ)).toEqual([]);
    expect(movedTests(before, cls(later.patterns, '2026-03-01'), [work('mon', 'exam', '2026-03-09', '10:00', 65)], TZ)).toEqual([]);
  });

  it('an exam over a lecture and its lab follows both, or the lecture alone when they part', () => {
    const lectureLab = cls([row('a', [1], '10:00', '11:00'), row('b', [1], '11:00', '12:00')]);
    const exam = [work('e', 'exam', '2026-03-09', '10:00', 120)];
    expect(movedTests(lectureLab, cls([row('a', [1], '13:00', '14:00'), row('b', [1], '14:00', '15:00')]), exam, TZ)).toEqual([{ id: 'e', due_at: at('2026-03-09', '13:00'), duration_minutes: 120 }]);
    expect(movedTests(lectureLab, cls([row('a', [1], '10:00', '11:00'), row('b', [1], '16:00', '17:00')]), exam, TZ)).toEqual([{ id: 'e', due_at: at('2026-03-09', '10:00'), duration_minutes: 60 }]);
  });

  it('an exam over a lecture and its lab keeps both when only the break between them changes', () => {
    const lectureLab = cls([row('a', [1], '10:00', '11:00'), row('b', [1], '11:00', '12:00')]);
    const exam = [work('e', 'exam', '2026-03-09', '10:00', 120)];
    expect(movedTests(lectureLab, cls([row('a', [1], '10:00', '10:50'), row('b', [1], '11:00', '12:00')]), exam, TZ)).toEqual([]);
    expect(movedTests(lectureLab, cls([row('a', [1], '10:00', '10:50'), row('b', [1], '11:10', '12:15')]), exam, TZ)).toEqual([{ id: 'e', due_at: at('2026-03-09', '10:00'), duration_minutes: 135 }]);
  });

  it('a save tried again moves each one from where it first was', () => {
    const two = cls([row('a', [1], '09:00'), row('b', [1], '10:00')]);
    const shifted = cls([row('a', [1], '10:00'), row('b', [1], '11:00')]);
    const nine = work('nine', 'quiz', '2026-03-09', '09:00');
    const moved = { ...nine, due_at: at('2026-03-09', '10:00') };
    const origins = new Map([[`nine ${Date.parse(moved.due_at)}`, nine]]);
    expect(movedTests(two, shifted, [moved], TZ, origins)).toEqual([]);
    expect(movedTests(two, two, [moved], TZ, origins)).toEqual([{ id: 'nine', due_at: nine.due_at, duration_minutes: null }]);
  });
});

describe('patternWrites', () => {
  const stored = [row('a', [1], '09:00:00', '10:00:00'), row('b', [3], '13:00:00', '14:00:00')];

  it('writes only what was edited, onto what is stored now', () => {
    const now = [{ ...stored[0], start_time: '08:00:00' }, stored[1], row('elsewhere', [5], '10:00:00')];
    const writes = patternWrites([{ row: row('a', [1, 5], '09:00'), edits: { weekdays: [1, 5] } }, { row: row('b', [3], '13:00'), edits: {} }], ['a', 'b'], now);
    expect(writes.upsert).toEqual([{ ...now[0], weekdays: [1, 5] }]);
    expect(writes.remove).toEqual([]);
    expect(writes.after.map((p) => p.id).sort()).toEqual(['a', 'b', 'elsewhere']);
  });

  it('removes only the times removed here', () => {
    const now = [...stored, row('elsewhere', [5], '10:00:00')];
    const writes = patternWrites([{ row: row('a', [1], '09:00'), edits: {} }], ['a', 'b'], now);
    expect(writes).toEqual({ upsert: [], remove: ['b'], after: [stored[0], now[2]] });
  });

  it('puts back an edited time that was removed elsewhere, and leaves an untouched one removed', () => {
    const writes = patternWrites([{ row: row('a', [1], '08:00'), edits: { start_time: '08:00' } }, { row: row('b', [3], '13:00'), edits: {} }], ['a', 'b'], []);
    expect(writes.upsert).toEqual([row('a', [1], '08:00')]);
  });

  it('adds a time once when another device already added the same one', () => {
    const now = [...stored, row('theirs', [2, 5], '16:00:00', '17:00:00')];
    expect(patternWrites([{ row: row('mine', [5, 2], '16:00', '17:00') }], [], now).upsert).toEqual([]);
    expect(patternWrites([{ row: row('mine', [5], '16:00', '17:00') }], [], now).upsert).toHaveLength(1);
  });
});
