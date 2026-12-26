import { describe, expect, it } from 'vitest';
import { MAX_PHOTO_ITEMS, photoBytes, photoRows, readPhotoItems, type PhotoContext, type PhotoItem, type PhotoRow } from './photo.js';

const NY = 'America/New_York';
const TODAY = '2027-03-10';
const read = (items: unknown[], today = TODAY) => readPhotoItems(items, { today, classIds: ['cs'] });
const raw = (over: Record<string, unknown> = {}) => ({ kind: 'event', title: 'Club fair', date: '2027-03-12', startTime: '14:00', endTime: null, location: null, classId: null, ...over });
const item = (over: Partial<PhotoItem> = {}): PhotoItem => ({ kind: 'event', title: 'Club fair', date: '2027-03-12', startTime: '14:00', endTime: null, location: null, classId: null, ...over });
const context = (over: Partial<PhotoContext> = {}): PhotoContext => ({
  tz: NY, today: TODAY, events: [], coursework: [],
  classes: [{ id: 'cs', name: 'CS 3500', color: '#3366ff', start_date: '2027-01-11', end_date: '2027-04-30', patterns: [{ kind: 'meeting', weekdays: [1, 4], start_time: '13:35', end_time: '15:15' }] }],
  ...over,
});
const only = (i: PhotoItem, c = context()): PhotoRow => photoRows([i], c)[0];
const written = (i: PhotoItem, c = context()) => {
  const row = only(i, c);
  if (row.state !== 'ready') throw new Error(row.reason);
  return row.write;
};

describe('readPhotoItems', () => {
  it('keeps good items and drops malformed ones one by one', () => {
    const items = read([raw(), null, raw({ kind: 'party' }), raw({ title: '  ' }), raw({ date: '2027-02-30' }), raw({ startTime: '25:00' }), raw({ title: 'Second' })]);
    expect(items.map((i) => i.title)).toEqual(['Club fair', 'Second']);
  });

  it('pads a one-digit hour and reads blanks as missing', () => {
    expect(read([raw({ startTime: '9:00', endTime: '', location: ' ' })])[0]).toMatchObject({ startTime: '09:00', endTime: null, location: null });
  });

  it('keeps an item with no date', () => {
    expect(read([raw({ date: null })])[0].date).toBeNull();
  });

  it('puts a date with no year on the next such day from today', () => {
    const dates = (md: string, today: string) => read([raw({ date: md })], today)[0].date;
    expect(dates('01-05', '2026-12-26')).toBe('2027-01-05');
    expect(dates('12-26', '2026-12-26')).toBe('2026-12-26');
    expect(dates('12-25', '2026-12-26')).toBe('2027-12-25');
    expect(dates('02-29', '2026-12-26')).toBe('2028-02-29');
  });

  it('forgets a class that isn’t the user’s', () => {
    expect(read([raw({ classId: 'cs' }), raw({ classId: 'someone-elses' })]).map((i) => i.classId)).toEqual(['cs', null]);
  });

  it('reads 24:00 as midnight', () => {
    const [read24] = read([raw({ startTime: '22:00', endTime: '24:00' })]);
    expect(read24.endTime).toBe('00:00');
    expect(written(read24).row).toMatchObject({ duration_minutes: 120 });
    expect(written(read([raw({ startTime: '00:00', endTime: '24:00' })])[0]).row).toMatchObject({ duration_minutes: 1440 });
  });

  it('keeps an item whose end time is unreadable, without the end', () => {
    expect(read([raw({ endTime: 'late' }), raw({ endTime: '25:00' }), raw({ endTime: '24:30' })]).map((i) => i.endTime)).toEqual([null, null, null]);
  });

  it('ignores an end with no start', () => {
    expect(read([raw({ kind: 'assignment', startTime: null, endTime: '17:00' })])[0].endTime).toBeNull();
  });

  it('stops at the cap', () => {
    expect(read(Array.from({ length: 30 }, () => raw()))).toHaveLength(MAX_PHOTO_ITEMS);
  });
});

describe('photoBytes', () => {
  it('counts the decoded size', () => {
    for (const n of [1, 2, 3, 100]) expect(photoBytes(Buffer.alloc(n).toString('base64'))).toBe(n);
  });
});

describe('photoRows', () => {
  it('writes an event an hour long at its local time, in the user’s timezone', () => {
    expect(written(item({ location: 'Curry' }))).toEqual({ table: 'events', row: { title: 'Club fair', starts_at: '2027-03-12T19:00:00.000Z', duration_minutes: 60, location: 'Curry' } });
    expect(written(item(), context({ tz: 'Europe/London' })).row).toMatchObject({ starts_at: '2027-03-12T14:00:00.000Z' });
  });

  it('keeps the wall time on each side of a daylight-saving change', () => {
    expect(written(item({ date: '2027-03-13' })).row).toMatchObject({ starts_at: '2027-03-13T19:00:00.000Z' });
    expect(written(item({ date: '2027-03-15' })).row).toMatchObject({ starts_at: '2027-03-15T18:00:00.000Z' });
  });

  it('measures the length across the skipped hour and past midnight', () => {
    expect(written(item({ date: '2027-03-14', startTime: '01:00', endTime: '04:00' })).row).toMatchObject({ duration_minutes: 120 });
    expect(written(item({ startTime: '22:00', endTime: '01:00' })).row).toMatchObject({ duration_minutes: 180 });
  });

  it('leaves an event with no time uncheckable', () => {
    expect(only(item({ startTime: null }))).toMatchObject({ state: 'blocked', reason: 'No time found' });
  });

  it('leaves anything with no date uncheckable', () => {
    expect(only(item({ date: null }))).toMatchObject({ state: 'blocked', reason: 'No date found' });
    expect(only(item({ kind: 'assignment', date: null, classId: 'cs' }))).toMatchObject({ state: 'blocked', reason: 'No date found' });
  });

  it('leaves an item whose title was cleared uncheckable, and trims one that was typed', () => {
    expect(only(item({ title: '  ' }))).toMatchObject({ state: 'blocked', reason: 'No title' });
    expect(written(item({ title: ' Club night ', location: ' ' })).row).toMatchObject({ title: 'Club night', location: null });
  });

  it('treats a year outside this century, as while one is half typed, as no date', () => {
    for (const date of ['0027-03-12', '0202-03-12', '9999-12-31']) expect(only(item({ date, startTime: '22:00', endTime: '01:00' }))).toMatchObject({ state: 'blocked', reason: 'No date found' });
  });

  it('ignores an end left behind when the start is cleared', () => {
    const row = only(item({ kind: 'exam', startTime: null, endTime: '17:00', classId: 'cs' }));
    expect(row).toMatchObject({ endTime: null, write: { row: { due_at: '2027-03-13T04:59:00.000Z', duration_minutes: null } } });
  });

  it('makes coursework with no time due at 11:59pm that day', () => {
    const i = item({ kind: 'assignment', title: 'HW 4', startTime: null, classId: 'cs', location: 'Gradescope' });
    expect(written(i)).toEqual({ table: 'coursework', row: { title: 'HW 4', class_id: 'cs', kind: 'assignment', due_at: '2027-03-13T04:59:00.000Z', duration_minutes: null, details: 'Gradescope' } });
    expect(only(i)).toMatchObject({ date: '2027-03-12', startTime: '23:59', due: true, cls: { name: 'CS 3500' } });
  });

  it('puts an exam on a class day with no time in that meeting', () => {
    const row = written(item({ kind: 'exam', title: 'Midterm', date: '2027-03-11', startTime: null, classId: 'cs' }));
    expect(row.row).toMatchObject({ due_at: '2027-03-11T18:35:00.000Z', duration_minutes: 100 });
  });

  it('keeps an exam’s own evening time and length', () => {
    const row = written(item({ kind: 'exam', date: '2027-03-11', startTime: '18:00', endTime: '20:00', classId: 'cs' }));
    expect(row.row).toMatchObject({ due_at: '2027-03-11T23:00:00.000Z', duration_minutes: 120 });
  });

  it('turns coursework with no class into an event that stays on its day', () => {
    expect(written(item({ kind: 'project', title: 'Poster', startTime: null }))).toEqual({ table: 'events', row: { title: 'Poster', starts_at: '2027-03-13T04:59:00.000Z', duration_minutes: 1, location: null } });
    expect(written(item({ kind: 'quiz', classId: 'gone', startTime: '10:00' })).row).toMatchObject({ duration_minutes: 60 });
  });

  it('notes a past date', () => {
    expect(only(item({ date: '2027-03-09' }))).toMatchObject({ state: 'ready', note: 'Past date' });
    expect(only(item({ date: TODAY }))).toMatchObject({ state: 'ready', note: null });
  });

  it('notes what’s already on the calendar, on the user’s local day', () => {
    const taken = context({
      coursework: [{ title: 'hw 4!', due_at: '2027-03-13T04:59:00.000Z' }],
      events: [
        { id: 'e1', title: 'Chess Club', starts_at: '2027-03-05T23:00:00.000Z', duration_minutes: 60, repeat: 'weekly', weekdays: [5], repeat_until: null, timezone: NY },
        { id: 'e2', title: 'Club fair', starts_at: '2027-03-19T19:00:00.000Z', duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, timezone: NY },
      ],
    });
    const notes = photoRows([item({ kind: 'assignment', title: 'HW 4', classId: 'cs', startTime: null }), item({ title: 'chess club' }), item()], taken).map((r) => r.state === 'ready' && r.note);
    expect(notes).toEqual(['Already on your calendar', 'Already on your calendar', null]);
  });

  it('notes a true repeat within the same photo as listed twice', () => {
    expect(photoRows([item(), item()], context()).map((r) => r.state === 'ready' && r.note)).toEqual([null, 'Listed twice']);
  });

  it('notes a repeat even when one of the two was coursework before its type was changed', () => {
    expect(photoRows([item(), item({ classId: 'cs' })], context()).map((r) => r.state === 'ready' && r.note)).toEqual([null, 'Listed twice']);
  });

  it('keeps the same title at another time or for another class', () => {
    const work = item({ kind: 'assignment', title: 'Reading', startTime: null, classId: 'cs' });
    const rows = photoRows([item({ title: 'Info session', startTime: '10:00' }), item({ title: 'Info session' }), work, { ...work, classId: null }], context());
    expect(rows.map((r) => r.state === 'ready' && r.note)).toEqual([null, null, null, null]);
  });
});
