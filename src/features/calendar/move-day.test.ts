import { describe, expect, it } from 'vitest';
import { utcToZoned, zonedToUtc } from '../../../shared/time';
import { buildItems, type CalendarData, type CalendarItem } from './build-items';
import { dayAndTime, firstDayShown } from '../../lib/move-work';
import { canMove, movedTo, placeItem } from './move-day';

const NY = 'America/New_York';
const base = { user_id: 'u', created_at: '', updated_at: '' };
const meeting = (id: string, weekdays: number[], start_time: string, end_time: string) =>
  ({ ...base, id, class_id: 'c1', kind: 'meeting', weekdays, start_time, end_time, location: null });
const cls: CalendarData['classes'][number] = {
  ...base, id: 'c1', semester_id: 's', name: 'CS 3500', color: '#2563eb', start_date: '2026-01-05', end_date: '2026-12-20',
  teacher: null, teacher_email: null, teacher_phone: null, location: null, syllabus_path: null,
  class_patterns: [meeting('p1', [1, 4], '11:45:00', '13:25:00'), meeting('p2', [3], '14:50:00', '16:00:00')],
};

const only = (part: Partial<CalendarData>, tz = NY) => buildItems({ classes: [cls], events: [], coursework: [], completions: [], ...part }, '2026-01-01', '2026-12-31', tz).find((i) => i.type !== 'class')!;
const event = (date: string, time: string, minutes: number, extra: object = {}) => only({
  events: [{
    ...base, id: 'e1', title: 'Trip', starts_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes: minutes, repeat: 'once', weekdays: [], repeat_until: null, timezone: NY,
    color: null, location: null, notes: null, link: null, is_completed: false, completed_at: null, source: 'manual', is_edited: false, ...extra,
  }],
});
const work = (kind: string, date: string, time: string, minutes: number | null = null) => only({
  coursework: [{
    ...base, id: 'w1', class_id: 'c1', kind, title: 'Work', due_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes: minutes, details: null,
    progress: null, is_completed: false, completed_at: null, source: 'manual', is_edited: false, canvas_assignment_id: null, canvas_url: null, canvas_fingerprint: null,
  }],
});
const placed = (item: CalendarItem, date: string, tz = NY) => {
  const { start, minutes } = movedTo(item, date, tz);
  const to = utcToZoned(start, tz);
  return [to.date, to.time, minutes];
};

describe('movedTo keeps the wall-clock time', () => {
  it('moves an event and leaves its length alone', () => {
    expect(placed(event('2026-06-01', '15:00', 90), '2026-06-04')).toEqual(['2026-06-04', '15:00', undefined]);
  });

  it('keeps 3pm at 3pm across both daylight-saving changes', () => {
    expect(movedTo(event('2026-03-06', '15:00', 60), '2026-03-09', NY).start.toISOString()).toBe('2026-03-09T19:00:00.000Z');
    expect(movedTo(event('2026-10-30', '15:00', 60), '2026-11-02', NY).start.toISOString()).toBe('2026-11-02T20:00:00.000Z');
  });

  it('keeps 11:59pm work on the day picked, on both change days too', () => {
    for (const day of ['2026-03-08', '2026-06-04', '2026-11-01']) expect(placed(work('assignment', '2026-02-10', '23:59'), day)).toEqual([day, '23:59', undefined]);
  });

  it('uses the time zone it is given', () => {
    const late = event('2026-06-01', '23:30', 30);
    expect(placed(late, '2026-06-10', 'America/Los_Angeles')).toEqual(['2026-06-10', '20:30', undefined]);
  });
});

describe('movedTo with events over several days', () => {
  const ends = (item: CalendarItem, date: string) => {
    const { start, minutes } = movedTo(item, date, NY);
    const end = utcToZoned(new Date(start.getTime() + (minutes ?? item.event!.duration_minutes) * 60_000), NY);
    return `${end.date} ${end.time}`;
  };

  it('ends at the same time of day across a daylight-saving change, both ways', () => {
    expect(ends(event('2026-06-05', '09:00', 2 * 1440 + 480), '2026-03-06')).toBe('2026-03-08 17:00');
    expect(ends(event('2026-06-05', '00:00', 2 * 1440), '2026-10-31')).toBe('2026-11-02 00:00');
  });

  it('gets its length back when it leaves the change', () => {
    const { start, minutes } = movedTo(event('2026-06-05', '09:00', 2880), '2026-03-07', NY);
    expect(minutes).toBe(2820);
    expect(movedTo(event('2026-03-07', utcToZoned(start, NY).time, minutes!), '2026-06-05', NY).minutes).toBe(2880);
  });

  it('starts on the day picked, whichever of its days it was opened from', () => {
    expect(placed(event('2026-06-05', '14:00', 2880), '2026-06-06')).toEqual(['2026-06-06', '14:00', undefined]);
  });
});

describe('movedTo with an exam or quiz in a class meeting', () => {
  it('starts from its stored time when it leaves class days', () => {
    expect(placed(work('quiz', '2026-09-14', '12:00'), '2026-09-15')).toEqual(['2026-09-15', '12:00', undefined]);
    expect(placed(work('exam', '2026-09-14', '11:45', 100), '2026-09-18')).toEqual(['2026-09-18', '11:45', undefined]);
  });

  it('takes the class’s place again on another class day, at that meeting’s time and length', () => {
    expect(placed(work('exam', '2026-09-14', '11:45', 100), '2026-09-17')).toEqual(['2026-09-17', '11:45', 100]);
    expect(placed(work('exam', '2026-09-14', '11:45', 100), '2026-09-16')).toEqual(['2026-09-16', '14:50', 70]);
    expect(placed(work('quiz', '2026-09-14', '11:45'), '2026-09-16')).toEqual(['2026-09-16', '14:50', undefined]);
  });

  it('keeps its own time when it was held outside class', () => {
    expect(placed(work('exam', '2026-09-14', '19:00', 120), '2026-09-16')).toEqual(['2026-09-16', '19:00', undefined]);
    expect(placed(work('exam', '2026-12-12', '09:00', 120), '2026-09-16')).toEqual(['2026-09-16', '09:00', undefined]);
  });

  it('takes the class’s place when its own time runs into the meeting, as quick add does', () => {
    expect(placed(work('exam', '2026-09-18', '11:00', 60), '2026-09-14')).toEqual(['2026-09-14', '11:45', 100]);
  });
});

it('only one-off events and coursework can move', () => {
  const classMeeting = buildItems({ classes: [cls], events: [], coursework: [], completions: [] }, '2026-09-14', '2026-09-14', NY)[0];
  expect([event('2026-06-01', '15:00', 60), work('quiz', '2026-09-14', '12:00'), classMeeting, event('2026-06-01', '15:00', 60, { repeat: 'weekly', weekdays: [1] })].map(canMove)).toEqual([true, true, false, false]);
});

it('names the date only when the day is outside this week', () => {
  const said = (date: string, time: string) => dayAndTime(zonedToUtc(date, time, NY), '2026-12-29', NY);
  expect([said('2026-12-27', '15:00'), said('2027-01-02', '23:59'), said('2027-01-03', '15:00'), said('2026-12-26', '09:30')])
    .toEqual(['Sun 3pm', 'Sat 11:59pm', 'Sun, Jan 3, 3pm', 'Sat, Dec 26, 9:30am']);
});

it('the days open on this week, or on the item’s own week when it is further off', () => {
  expect(firstDayShown('2026-12-20', '2026-12-29')).toBe('2026-12-27');
  expect(firstDayShown('2027-01-09', '2026-12-29')).toBe('2026-12-27');
  expect(firstDayShown('2027-01-13', '2026-12-29')).toBe('2027-01-10');
});

describe('placeItem shows a dropped item where it lands before the save is back', () => {
  const quiz = work('quiz', '2026-09-14', '12:00');
  const trip = event('2026-06-05', '09:00', 2880);
  const shown: CalendarData = { classes: [cls], events: [trip.event!], coursework: [quiz.coursework!], completions: [] };
  const titles = (data: CalendarData, day: string) => buildItems(data, day, day, NY).map((i) => i.title);

  it('fills the class meeting on its new day and gives the old one back', () => {
    const after = placeItem(shown, quiz, { ...movedTo(quiz, '2026-09-16', NY), edited: true });
    expect([titles(after, '2026-09-14'), titles(after, '2026-09-16')]).toEqual([['CS 3500'], ['Work']]);
    expect(after.coursework[0].is_edited).toBe(true);
  });

  it('places only the item that moved, with its new length', () => {
    const after = placeItem(shown, trip, { ...movedTo(trip, '2026-03-07', NY), edited: true });
    expect(after.coursework).toEqual(shown.coursework);
    expect(after.events[0]).toMatchObject({ starts_at: '2026-03-07T14:00:00.000Z', duration_minutes: 2820, is_edited: true });
  });

  it('puts back a length that was empty', () => {
    const moved = placeItem(shown, quiz, { start: quiz.startsAt, minutes: 70, edited: true });
    expect(placeItem(moved, quiz, { start: new Date(quiz.coursework!.due_at), minutes: null, edited: false }).coursework).toEqual([{ ...quiz.coursework, due_at: new Date(quiz.coursework!.due_at).toISOString() }]);
  });
});
