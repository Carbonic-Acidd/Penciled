import { describe, expect, it } from 'vitest';
import type { RecurringClass } from './recurrence.js';
import { importKeepsTime, meetingChoices, replacedMeetings, replacesMeeting, slotSpan, snapToMeeting, timeChanged } from './replace-class.js';
import { zonedToUtc } from './time.js';

const NY = 'America/New_York';
const at = (date: string, time: string) => zonedToUtc(date, time, NY).toISOString();
// Mondays 10:30–11:35 and 2–3pm; Thursdays 9–10:40.
const cls: RecurringClass = {
  id: 'c1', start_date: '2026-01-12', end_date: '2026-04-24',
  patterns: [
    { id: 'p1', kind: 'meeting', weekdays: [1], start_time: '10:30', end_time: '11:35' },
    { id: 'p2', kind: 'meeting', weekdays: [1], start_time: '14:00', end_time: '15:00' },
    { id: 'p3', kind: 'meeting', weekdays: [4], start_time: '09:00', end_time: '10:40' },
  ],
};
const work = (kind: string, due_at: string, duration_minutes: number | null = null) => ({ class_id: 'c1', kind, due_at, duration_minutes });

describe('snapToMeeting', () => {
  it('moves a quiz with a default time to the first meeting that day', () => {
    expect(snapToMeeting(work('quiz', at('2026-03-02', '23:59')), cls, NY, false)).toMatchObject({ due_at: at('2026-03-02', '10:30'), duration_minutes: null });
  });

  it('gives an exam the whole meeting, even when it said 15 minutes', () => {
    expect(snapToMeeting(work('exam', at('2026-03-05', '09:00'), 15), cls, NY, true)).toMatchObject({ due_at: at('2026-03-05', '09:00'), duration_minutes: 100 });
  });

  it('picks the meeting a stated time falls in', () => {
    expect(snapToMeeting(work('quiz', at('2026-03-02', '14:20')), cls, NY, true)?.due_at).toBe(at('2026-03-02', '14:00'));
  });

  it('keeps a stated time outside every meeting (an evening midterm)', () => {
    expect(snapToMeeting(work('exam', at('2026-03-02', '19:00'), 120), cls, NY, true)).toBeNull();
  });

  it('leaves days without class (a final in exam week) and assignments alone', () => {
    expect(snapToMeeting(work('exam', at('2026-03-03', '09:00')), cls, NY, false)).toBeNull();
    expect(snapToMeeting(work('exam', at('2026-04-27', '09:00')), cls, NY, false)).toBeNull(); // after the last class
    expect(snapToMeeting(work('assignment', at('2026-03-02', '23:59')), cls, NY, false)).toBeNull();
  });

  it('twice a day: an exam over both meetings keeps both, a quiz in the second meeting goes there', () => {
    // Mondays 10:30–11:35 and 2–3pm: an exam 10:30am–3:40pm covers both and runs to 3pm.
    expect(snapToMeeting(work('exam', at('2026-03-02', '10:30'), 310), cls, NY, true)).toMatchObject({ due_at: at('2026-03-02', '10:30'), duration_minutes: 270 });
    expect(snapToMeeting(work('quiz', at('2026-03-02', '14:30')), cls, NY, true)?.due_at).toBe(at('2026-03-02', '14:00'));
    // No time given: the first meeting, never the second, whatever default time or length it came with.
    expect(snapToMeeting(work('exam', at('2026-03-02', '09:00'), 360), cls, NY, false)).toMatchObject({ due_at: at('2026-03-02', '10:30'), duration_minutes: 65 });
    expect(snapToMeeting(work('quiz', at('2026-03-02', '14:30')), cls, NY, false)?.due_at).toBe(at('2026-03-02', '10:30'));
  });

  it('uses the local meeting time on both sides of the March DST change', () => {
    expect(snapToMeeting(work('quiz', at('2026-03-02', '23:59')), cls, NY, false)?.due_at).toBe('2026-03-02T15:30:00.000Z'); // EST
    expect(snapToMeeting(work('quiz', at('2026-03-09', '23:59')), cls, NY, false)?.due_at).toBe('2026-03-09T14:30:00.000Z'); // EDT
  });
});

describe('replacesMeeting', () => {
  const meeting = { startsAt: new Date(at('2026-03-02', '10:30')), endsAt: new Date(at('2026-03-02', '11:35')) };

  it('counts an exam that overlaps the meeting and a quiz due during it', () => {
    expect(replacesMeeting(work('exam', at('2026-03-02', '10:00'), 45), 'c1', meeting)).toBe(true);
    expect(replacesMeeting(work('quiz', at('2026-03-02', '11:00')), 'c1', meeting)).toBe(true);
  });

  it('ignores another class, assignments, and times outside the meeting', () => {
    expect(replacesMeeting(work('exam', at('2026-03-02', '10:30'), 60), 'c2', meeting)).toBe(false);
    expect(replacesMeeting(work('assignment', at('2026-03-02', '10:30')), 'c1', meeting)).toBe(false);
    expect(replacesMeeting(work('quiz', at('2026-03-02', '11:35')), 'c1', meeting)).toBe(false);
    expect(replacesMeeting(work('exam', at('2026-03-02', '09:30'), 60), 'c1', meeting)).toBe(false); // ends as class starts
  });
});

describe('replacedMeetings', () => {
  it('finds the meeting an exam takes, with its pattern', () => {
    expect(replacedMeetings(cls, work('exam', at('2026-03-02', '14:00'), 60), NY).map((m) => [m.date, m.patternId])).toEqual([['2026-03-02', 'p2']]);
    expect(replacedMeetings(cls, work('exam', at('2026-03-02', '19:00'), 60), NY)).toEqual([]);
  });
});

describe('slotSpan', () => {
  it('runs from the first meeting an exam takes to the end of the last', () => {
    const back2back: RecurringClass = { ...cls, patterns: [...cls.patterns, { id: 'p4', kind: 'meeting', weekdays: [1], start_time: '11:45', end_time: '13:00' }] };
    const span = slotSpan(replacedMeetings(back2back, work('exam', at('2026-03-02', '10:30'), 150), NY));
    expect([span?.startsAt.toISOString(), span?.endsAt.toISOString()]).toEqual([at('2026-03-02', '10:30'), at('2026-03-02', '13:00')]);
    expect(slotSpan([])).toBeUndefined();
  });
});

describe('importKeepsTime and timeChanged', () => {
  it('never keeps Canvas’s due time; keeps a syllabus time only when stated', () => {
    expect(importKeepsTime('canvas', { due_at: at('2026-03-02', '19:00') }, NY)).toBe(false);
    expect(importKeepsTime('syllabus', { due_at: at('2026-03-02', '19:00'), time_stated: true }, NY)).toBe(true);
    expect(importKeepsTime('syllabus', { due_at: at('2026-03-02', '09:00'), time_stated: false }, NY)).toBe(false);
    // Queued before time_stated: 9am was the default, anything else was in the syllabus.
    expect(importKeepsTime('syllabus', { due_at: at('2026-03-02', '09:00') }, NY)).toBe(false);
    expect(importKeepsTime('syllabus', { due_at: at('2026-03-02', '18:00') }, NY)).toBe(true);
  });

  it('counts only a new time of day, not a new date or another string format', () => {
    expect(timeChanged('2026-03-02T15:30:00+00:00', '2026-03-02T15:30:00.000Z', NY)).toBe(false);
    expect(timeChanged(at('2026-03-02', '23:59'), at('2026-03-05', '23:59'), NY)).toBe(false);
    expect(timeChanged(at('2026-03-02', '23:59'), at('2026-03-02', '19:00'), NY)).toBe(true);
    expect(timeChanged(at('2026-03-02', '23:59'), undefined, NY)).toBe(false);
  });
});

describe('meetingChoices', () => {
  const morning = new Date(at('2026-03-02', '08:00'));

  it('lists the next two weeks of meetings, both of a twice-a-day Monday', () => {
    const list = meetingChoices(cls, '2026-03-02', morning, NY);
    expect(list).toHaveLength(6); // Mon ×2, Thu, Mon ×2, Thu
    expect(list.slice(0, 3).map((o) => [o.date, o.patternId])).toEqual([['2026-03-02', 'p1'], ['2026-03-02', 'p2'], ['2026-03-05', 'p3']]);
  });

  it('leaves out today’s meetings that are over, unless today is the chosen date', () => {
    const noon = new Date(at('2026-03-02', '12:00'));
    expect(meetingChoices(cls, '2026-03-05', noon, NY)[0].patternId).toBe('p2');
    expect(meetingChoices(cls, '2026-03-02', noon, NY)[0].patternId).toBe('p1');
  });

  it('always has the chosen date’s meetings, even past the cap or two weeks out', () => {
    // Twice a day, every weekday: 20 meetings in two weeks, capped at 8; a date 10 days out still shows both of its.
    const busy: RecurringClass = { ...cls, patterns: [
      { id: 'a', kind: 'meeting', weekdays: [1, 2, 3, 4, 5], start_time: '09:00', end_time: '09:50' },
      { id: 'b', kind: 'meeting', weekdays: [1, 2, 3, 4, 5], start_time: '13:00', end_time: '13:50' },
    ] };
    const list = meetingChoices(busy, '2026-03-12', morning, NY);
    expect(list).toHaveLength(8);
    expect(list.filter((o) => o.date === '2026-03-12').map((o) => o.patternId)).toEqual(['a', 'b']);
    const far = meetingChoices(cls, '2026-04-06', morning, NY);
    expect(far.slice(-2).map((o) => [o.date, o.patternId])).toEqual([['2026-04-06', 'p1'], ['2026-04-06', 'p2']]);
    expect(meetingChoices(cls, '2026-04-26', new Date(at('2026-04-20', '08:00')), NY).map((o) => o.date)).toEqual(['2026-04-20', '2026-04-20', '2026-04-23']); // class ends Apr 24
  });
});
