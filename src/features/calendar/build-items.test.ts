import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../../../shared/time';
import { buildItems, groupByDate, isAllDay, itemDates, shiftDays, type CalendarData } from './build-items';
import { placeItem } from './move-day';

const NY = 'America/New_York';
const base = { user_id: 'u', created_at: '', updated_at: '' };

const data: CalendarData = {
  classes: [
    {
      ...base, id: 'c1', semester_id: 's', name: 'Algebra', color: '#16a34a', start_date: '2026-03-01', end_date: '2026-03-31',
      teacher: null, teacher_email: null, teacher_phone: null, location: 'Richards', syllabus_path: null,
      class_patterns: [{ ...base, id: 'p1', class_id: 'c1', kind: 'meeting', weekdays: [1], start_time: '10:30:00', end_time: '11:35:00', location: null }],
    },
  ],
  events: [
    {
      ...base, id: 'e1', title: 'Trip', starts_at: '2026-03-06T19:00:00Z', duration_minutes: 2880, repeat: 'once', weekdays: [], repeat_until: null, timezone: 'America/New_York',
      color: null, location: null, notes: null, link: null, is_completed: false, completed_at: null, source: 'manual', is_edited: false,
    },
  ],
  coursework: [
    {
      ...base, id: 'w1', class_id: 'c1', kind: 'assignment', title: 'HW 5', due_at: '2026-03-10T03:59:00Z', duration_minutes: null, details: null,
      progress: null, is_completed: true, completed_at: null, source: 'canvas', is_edited: false, canvas_assignment_id: 5, canvas_url: null, canvas_fingerprint: null,
    },
  ],
  completions: [{ id: 'x', user_id: 'u', created_at: '', class_id: 'c1', event_id: null, occurrence_date: '2026-03-09', occurrence_time: '10:30:00' }],
};

describe('buildItems', () => {
  const items = buildItems(data, '2026-03-08', '2026-03-14', NY);

  it('marks a completed class meeting only on its date and gives coursework the class color', () => {
    const cls = items.filter((i) => i.type === 'class');
    expect(cls.map((i) => [i.date, i.isCompleted])).toEqual([['2026-03-09', true]]);
    const hw = items.find((i) => i.type === 'assignment')!;
    expect(hw).toMatchObject({ date: '2026-03-09', isMarker: true, isCompleted: true, color: '#16a34a', endsAt: null });
  });

  it('marks only the meeting done when a class meets twice that day', () => {
    const twice = { ...data.classes[0], class_patterns: [...data.classes[0].class_patterns, { ...data.classes[0].class_patterns[0], id: 'p2', start_time: '15:00:00', end_time: '16:05:00' }] };
    const cls = buildItems({ ...data, classes: [twice] }, '2026-03-09', '2026-03-09', NY).filter((i) => i.type === 'class');
    expect(cls.map((i) => [i.time, i.isCompleted])).toEqual([['10:30', true], ['15:00', false]]);
  });

  it('keeps work due at the same minute in the same order, whichever order the database returns it in', () => {
    const work = ['Quiz prep', 'Essay', 'Essay'].map((title, n) => ({ ...data.coursework[0], id: `w${n}`, title }));
    const order = (coursework: typeof work) => buildItems({ ...data, coursework }, '2026-03-09', '2026-03-09', NY).filter((i) => i.coursework).map((i) => i.itemId);
    expect(order(work)).toEqual(['w1', 'w2', 'w0']);
    expect(order(work.toReversed())).toEqual(['w1', 'w2', 'w0']);
  });

  it('shows a multi-day event on each day it covers', () => {
    const byDate = groupByDate(items, '2026-03-08', '2026-03-14', NY);
    expect(byDate.get('2026-03-08')?.map((i) => i.title)).toEqual(['Trip']);
    expect(byDate.has('2026-03-09') && byDate.get('2026-03-09')!.some((i) => i.title === 'Trip')).toBe(false);
  });

  it('keeps an exam due 11:59pm on its own day', () => {
    const exam = { ...data.coursework[0], id: 'w2', kind: 'exam', due_at: '2026-03-11T03:59:00Z', duration_minutes: 120 };
    const byDate = groupByDate(buildItems({ ...data, coursework: [exam] }, '2026-03-08', '2026-03-14', NY), '2026-03-08', '2026-03-14', NY);
    expect(byDate.get('2026-03-10')?.some((i) => i.type === 'exam')).toBe(true);
    expect(byDate.get('2026-03-11')?.some((i) => i.type === 'exam') ?? false).toBe(false);
  });

  it('gives an event with no color pencil yellow', () => {
    expect(items.find((i) => i.title === 'Trip')?.color).toBe('#fcd056');
  });

  it('hides toggled-off types', () => {
    expect(buildItems(data, '2026-03-08', '2026-03-14', NY, ['class', 'event']).map((i) => i.type)).toEqual(['assignment']);
  });
});

describe('buildItems: an exam or quiz in class takes its place', () => {
  const cw = (id: string, kind: string, due_at: string, extra: object = {}) => ({ ...data.coursework[0], id, kind, due_at, duration_minutes: null, is_completed: false, ...extra });
  const classDays = (coursework: CalendarData['coursework'], hidden: string[] = []) =>
    buildItems({ ...data, completions: [], coursework }, '2026-03-08', '2026-03-21', NY, hidden).filter((i) => i.type === 'class').map((i) => i.date);
  // Algebra meets Mondays 10:30–11:35 (EDT after Mar 8): Mar 9 and Mar 16.

  it('hides the class on the day of an exam in its slot, and only that day', () => {
    expect(classDays([cw('x1', 'exam', '2026-03-09T14:30:00Z', { duration_minutes: 65 })])).toEqual(['2026-03-16']);
  });

  it('draws a quiz in class as a block filling the meeting, with its room', () => {
    const items = buildItems({ ...data, completions: [], coursework: [cw('q1', 'quiz', '2026-03-09T14:40:00Z')] }, '2026-03-08', '2026-03-14', NY);
    expect(items.some((i) => i.type === 'class')).toBe(false);
    expect(items.find((i) => i.type === 'quiz')).toMatchObject({
      isMarker: false, startsAt: new Date('2026-03-09T14:30:00Z'), endsAt: new Date('2026-03-09T15:35:00Z'), location: 'Richards',
    });
  });

  it('draws a short exam in class over the whole meeting', () => {
    const items = buildItems({ ...data, completions: [], coursework: [cw('x1', 'exam', '2026-03-09T14:45:00Z', { duration_minutes: 15 })] }, '2026-03-08', '2026-03-14', NY);
    expect(items.find((i) => i.type === 'exam')).toMatchObject({ startsAt: new Date('2026-03-09T14:30:00Z'), endsAt: new Date('2026-03-09T15:35:00Z') });
  });

  it('keeps the class for an exam outside class time, another class’s exam, or an assignment', () => {
    expect(classDays([cw('x1', 'exam', '2026-03-09T23:00:00Z', { duration_minutes: 120 })])).toEqual(['2026-03-09', '2026-03-16']);
    expect(classDays([cw('x2', 'exam', '2026-03-09T14:30:00Z', { class_id: 'other' })])).toEqual(['2026-03-09', '2026-03-16']);
    expect(classDays([cw('x3', 'assignment', '2026-03-09T14:30:00Z')])).toEqual(['2026-03-09', '2026-03-16']);
  });

  it('still hides the class when the exam is done or exams are filtered out', () => {
    expect(classDays([cw('x1', 'exam', '2026-03-09T14:30:00Z', { is_completed: true })])).toEqual(['2026-03-16']);
    expect(classDays([cw('x1', 'exam', '2026-03-09T14:30:00Z')], ['exam'])).toEqual(['2026-03-16']);
  });
});

describe('buildItems: New York around the 2027 daylight-saving changes', () => {
  const cls = { ...data.classes[0], start_date: '2027-01-11', end_date: '2027-12-10', class_patterns: [{ ...data.classes[0].class_patterns[0], weekdays: [1, 5], start_time: '14:00:00', end_time: '15:05:00' }] };
  const hw = (id: string, due_at: string, extra: object = {}) => ({ ...data.coursework[0], id, due_at, is_completed: false, ...extra });
  const ev = (id: string, starts_at: string, duration_minutes = 60) => ({ ...data.events[0], id, title: id, starts_at, duration_minutes });
  const at = (cd: CalendarData, from: string, to: string) => buildItems(cd, from, to, NY);
  const empty: CalendarData = { classes: [], events: [], coursework: [], completions: [] };

  it('a 2pm class stays 2pm local across both changes, and its UTC instant shifts by an hour', () => {
    const rows = (from: string, to: string) => at({ ...empty, classes: [cls] }, from, to).map((i) => [i.date, i.time, i.startsAt.toISOString()]);
    expect(rows('2027-03-12', '2027-03-15')).toEqual([['2027-03-12', '14:00', '2027-03-12T19:00:00.000Z'], ['2027-03-15', '14:00', '2027-03-15T18:00:00.000Z']]);
    expect(rows('2027-11-05', '2027-11-08')).toEqual([['2027-11-05', '14:00', '2027-11-05T18:00:00.000Z'], ['2027-11-08', '14:00', '2027-11-08T19:00:00.000Z']]);
  });

  it('marks a meeting done after the change by its local date and time', () => {
    const completions = [{ id: 'x', user_id: 'u', created_at: '', class_id: 'c1', event_id: null, occurrence_date: '2027-03-15', occurrence_time: '14:00:00' }];
    expect(at({ ...empty, classes: [cls], completions }, '2027-03-12', '2027-03-15').map((i) => [i.date, i.isCompleted])).toEqual([['2027-03-12', false], ['2027-03-15', true]]);
  });

  it('keeps work due 11:59pm on its own day, on and around both change days', () => {
    const coursework = [
      hw('jan', '2027-01-16T04:59:00Z'),
      hw('spring', '2027-03-15T03:59:00Z'),
      hw('before-fall', '2027-11-07T03:59:00Z'),
      hw('fall', '2027-11-08T04:59:00Z'),
    ];
    const items = at({ ...empty, coursework }, '2027-01-01', '2027-12-31');
    expect(items.map((i) => [i.itemId, i.date, i.isMarker, i.endsAt])).toEqual([
      ['jan', '2027-01-15', true, null],
      ['spring', '2027-03-14', true, null],
      ['before-fall', '2027-11-06', true, null],
      ['fall', '2027-11-07', true, null],
    ]);
    const byDate = groupByDate(items, '2027-01-01', '2027-12-31', NY);
    expect([...byDate.keys()]).toEqual(['2027-01-15', '2027-03-14', '2027-11-06', '2027-11-07']);
  });

  it('an exam due 11:59pm on 2027-11-07 ends at that local midnight, not 2 hours later', () => {
    const items = at({ ...empty, coursework: [hw('x', '2027-11-08T04:59:00Z', { kind: 'exam', duration_minutes: 120 })] }, '2027-11-01', '2027-11-14');
    expect(items[0]).toMatchObject({ date: '2027-11-07', endsAt: new Date('2027-11-08T05:00:00Z') });
    expect([...groupByDate(items, '2027-11-01', '2027-11-14', NY).keys()]).toEqual(['2027-11-07']);
  });

  it('an event at local midnight shows on that day only, and one ending at midnight stays on its day', () => {
    const items = at({ ...empty, events: [ev('midnight', '2027-03-14T05:00:00Z'), ev('late', '2027-03-15T03:00:00Z')] }, '2027-03-13', '2027-03-16');
    const byDate = groupByDate(items, '2027-03-13', '2027-03-16', NY);
    expect([...byDate].map(([d, list]) => [d, list.map((i) => i.title)])).toEqual([['2027-03-14', ['midnight', 'late']]]);
  });
});

describe('isAllDay', () => {
  it('counts local days, so midnight to midnight on a daylight-saving day is all day', () => {
    expect(isAllDay(zonedToUtc('2027-03-14', '00:00', NY), zonedToUtc('2027-03-15', '00:00', NY), NY)).toBe(true);
    expect(isAllDay(zonedToUtc('2027-11-07', '00:00', NY), zonedToUtc('2027-11-07', '23:30', NY), NY)).toBe(false);
  });

  it('is a day or more of local time', () => {
    expect(isAllDay(zonedToUtc('2027-02-01', '09:00', NY), zonedToUtc('2027-02-02', '09:00', NY), NY)).toBe(true);
    expect(isAllDay(zonedToUtc('2027-02-01', '09:00', NY), zonedToUtc('2027-02-02', '08:59', NY), NY)).toBe(false);
    expect(isAllDay(zonedToUtc('2027-02-01', '09:00', NY), null, NY)).toBe(false);
  });
});

describe('a weekly event from another timezone', () => {
  const nightly = { ...data.events[0], id: 'e5', starts_at: '2026-03-01T03:00:00Z', duration_minutes: 60, repeat: 'weekly', weekdays: [0, 1, 2, 3, 4, 5, 6] };
  const mark = { ...data.completions[0], class_id: null, event_id: 'e5', occurrence_time: null };

  it('is done on the day it shows here when marked by the day there', () => {
    const items = buildItems({ ...data, classes: [], coursework: [], events: [nightly], completions: [{ ...mark, occurrence_date: '2026-03-03' }] }, '2026-03-03', '2026-03-05', 'Europe/London');
    expect(items.map((i) => [i.date, i.isCompleted])).toEqual([['2026-03-03', false], ['2026-03-04', true], ['2026-03-05', false]]);
  });

  it('keeps both when a clock change puts two on one day here', () => {
    const items = buildItems({ ...data, classes: [], coursework: [], events: [{ ...nightly, starts_at: '2026-03-02T00:00:00Z' }], completions: [] }, '2026-03-08', '2026-03-08', 'Europe/London');
    expect(items).toHaveLength(2);
    expect(new Set(items.map((i) => i.key)).size).toBe(2);
  });
});

describe('moving an item to another day', () => {
  const quizInClass: CalendarData = { ...data, coursework: [{ ...data.coursework[0], kind: 'quiz', title: 'Quiz', due_at: '2026-03-09T14:40:00Z' }] };
  const find = (from: CalendarData, title: string) => buildItems(from, '2026-02-22', '2026-04-04', NY).find((i) => i.title === title)!;

  it('keeps 11:59pm on the day it lands on, across the clock change both ways', () => {
    const hw = find(data, 'HW 5');
    expect(shiftDays(hw, -3, NY)).toMatchObject({ date: '2026-03-06', startsAt: new Date('2026-03-07T04:59:00Z'), endsAt: null });
    expect(shiftDays(shiftDays(hw, -3, NY), 3, NY)).toMatchObject({ date: '2026-03-09', startsAt: hw.startsAt });
  });

  it('shifts every day of a longer event and keeps its length', () => {
    const trip = shiftDays(find(data, 'Trip'), 10, NY);
    expect(itemDates(trip, '2026-03-01', '2026-03-31', NY)).toEqual(['2026-03-16', '2026-03-17', '2026-03-18']);
    expect(trip.startsAt).toEqual(new Date('2026-03-16T18:00:00Z'));
    expect(trip.endsAt).toEqual(new Date('2026-03-18T18:00:00Z'));
  });

  it('gives a quiz in a class meeting the time it is drawn at, and brings the class back', () => {
    const quiz = find(quizInClass, 'Quiz');
    const { startsAt } = shiftDays(quiz, 4, NY);
    expect(startsAt).toEqual(zonedToUtc('2026-03-13', '10:30', NY));
    const after = placeItem(quizInClass, quiz, { start: startsAt, edited: true });
    expect(find(after, 'Quiz')).toMatchObject({ date: '2026-03-13', coursework: { is_edited: true } });
    expect(buildItems(after, '2026-03-09', '2026-03-09', NY).map((i) => i.title)).toEqual(['Algebra']);
  });

  it('places only the item that moved', () => {
    const start = zonedToUtc('2026-03-20', '14:00', NY);
    const after = placeItem(data, find(data, 'Trip'), { start, edited: true });
    expect(after.coursework).toEqual(data.coursework);
    expect(find(after, 'Trip')).toMatchObject({ date: '2026-03-20', startsAt: start });
  });
});
