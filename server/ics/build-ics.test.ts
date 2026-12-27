import { describe, expect, it } from 'vitest';
import { addDays, dateRange, weekdayOf, zonedToUtc } from '../../shared/time.js';
import { buildIcs, escapeText, foldLine, type IcsInput } from './build-ics.js';
import { vtimezone } from './vtimezone.js';

const NY = 'America/New_York';
const now = new Date('2026-03-01T12:00:00Z');
const unfold = (ics: string) => ics.replace(/\r\n /g, '');
const events = (ics: string) => unfold(ics).split('BEGIN:VEVENT').slice(1).map((e) => e.split('END:VEVENT')[0]);

const base: IcsInput = {
  tz: NY,
  now,
  classes: [{
    id: 'c1', name: 'Linear Algebra', location: 'Richards 300', start_date: '2026-01-12', end_date: '2026-04-24',
    class_patterns: [
      { id: 'p1', kind: 'meeting', weekdays: [1, 3], start_time: '14:00:00', end_time: '15:05:00', location: null },
      { id: 'p2', kind: 'office_hours', weekdays: [2], start_time: '12:00:00', end_time: '13:00:00', location: null },
    ],
  }],
  events: [],
  coursework: [],
  completions: [],
};

describe('buildIcs: classes', () => {
  it('emits one weekly VEVENT per meeting pattern in local time with a UTC UNTIL; no office hours', () => {
    const [ev, ...rest] = events(buildIcs(base));
    expect(rest).toHaveLength(0);
    expect(ev).toContain('SUMMARY:Linear Algebra');
    expect(ev).toContain('LOCATION:Richards 300');
    expect(ev).toContain('DTSTART;TZID=America/New_York:20260112T140000');
    expect(ev).toContain('DURATION:PT65M');
    expect(ev).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260425T035959Z');
    expect(ev).not.toContain('EXDATE');
  });

  it('keeps 2pm local on both sides of the March DST change (wall time + TZID, no UTC drift)', () => {
    const ics = unfold(buildIcs({ ...base, completions: [
      { class_id: 'c1', event_id: null, occurrence_date: '2026-03-04', occurrence_time: '14:00:00' }, // before DST (EST)
      { class_id: 'c1', event_id: null, occurrence_date: '2026-03-09', occurrence_time: '14:00:00' }, // after DST (EDT)
    ] }));
    expect(ics).toContain('EXDATE;TZID=America/New_York:20260304T140000,20260309T140000');
  });

  it('excludes only the meeting marked done when a class meets twice that day', () => {
    const twice = { ...base.classes[0], class_patterns: [
      { id: 'p1', kind: 'meeting', weekdays: [1], start_time: '10:00:00', end_time: '11:00:00', location: null },
      { id: 'p3', kind: 'meeting', weekdays: [1], start_time: '15:00:00', end_time: '16:00:00', location: null },
    ] };
    const [morning, afternoon] = events(buildIcs({ ...base, classes: [twice], completions: [
      { class_id: 'c1', event_id: null, occurrence_date: '2026-03-09', occurrence_time: '10:00:00' },
    ] }));
    expect(morning).toContain('EXDATE;TZID=America/New_York:20260309T100000');
    expect(afternoon).not.toContain('EXDATE');
  });

  it('starts on the first matching weekday on or after the class start', () => {
    const ics = buildIcs({ ...base, classes: [{ ...base.classes[0], start_date: '2026-01-13' }] });
    expect(ics).toContain('DTSTART;TZID=America/New_York:20260114T140000');
  });
});

describe('buildIcs: events and coursework', () => {
  const ev = { id: 'e1', title: 'Club; meeting, weekly', starts_at: '2026-10-29T23:00:00Z', duration_minutes: 60, repeat: 'weekly', weekdays: [4], repeat_until: '2026-11-19', timezone: null, location: null, notes: 'Line 1\nLine 2', link: null, is_completed: false };

  it('weekly events keep their local time across the November DST change', () => {
    const [e] = events(buildIcs({ ...base, classes: [], events: [ev], completions: [{ class_id: null, event_id: 'e1', occurrence_date: '2026-11-05' }] }));
    expect(e).toContain('DTSTART;TZID=America/New_York:20261029T190000'); // 7pm EDT
    expect(e).toContain('RRULE:FREQ=WEEKLY;BYDAY=TH;UNTIL=20261120T045959Z');
    expect(e).toContain('EXDATE;TZID=America/New_York:20261105T190000'); // still 7pm, now EST
    expect(e).toContain('SUMMARY:Club\\; meeting\\, weekly');
    expect(e).toContain('DESCRIPTION:Line 1\\nLine 2');
  });

  it('all-day events are dates, with the day after the last one as the end', () => {
    const trip = { ...ev, title: 'Ski trip', starts_at: '2027-01-04T05:00:00Z', duration_minutes: 5 * 1440, repeat: 'once', weekdays: [], repeat_until: null };
    const [e] = events(buildIcs({ ...base, classes: [], events: [trip] }));
    expect(e).toContain('DTSTART;VALUE=DATE:20270104');
    expect(e).toContain('DTEND;VALUE=DATE:20270109');
    expect(e).not.toContain('DURATION');
    const off = { ...ev, title: 'No work', starts_at: '2027-01-08T05:00:00Z', duration_minutes: 1440, weekdays: [5], repeat_until: '2027-02-05' };
    const [weekly] = events(buildIcs({ ...base, classes: [], events: [off], completions: [{ class_id: null, event_id: 'e1', occurrence_date: '2027-01-15' }] }));
    expect(weekly).toContain('DTSTART;VALUE=DATE:20270108');
    expect(weekly).toContain('DTEND;VALUE=DATE:20270109');
    expect(weekly).toContain('RRULE:FREQ=WEEKLY;BYDAY=FR;UNTIL=20270205');
    expect(weekly).not.toContain('UNTIL=20270205T');
    expect(weekly).toContain('EXDATE;VALUE=DATE:20270115');
  });

  it('leaves out completed one-off events and coursework', () => {
    const once = { ...ev, id: 'e2', title: 'Done thing', repeat: 'once', weekdays: [], repeat_until: null, is_completed: true };
    const cw = { id: 'w1', title: 'HW 1', kind: 'assignment', due_at: '2026-03-10T03:59:00Z', duration_minutes: null, details: null, canvas_url: null, is_completed: true };
    const ics = buildIcs({ ...base, classes: [], events: [once], coursework: [cw] });
    expect(events(ics)).toHaveLength(0);
  });

  it('due items are short events at the due time; exams use their length', () => {
    const cw = [
      { id: 'w1', title: 'HW 1', kind: 'assignment', due_at: '2026-03-10T03:59:00Z', duration_minutes: null, details: null, canvas_url: 'https://canvas/1', is_completed: false, className: 'Algebra' },
      { id: 'w2', title: 'Midterm', kind: 'exam', due_at: '2026-03-12T22:00:00Z', duration_minutes: 90, details: null, canvas_url: null, is_completed: false },
    ];
    const [hw, exam] = events(buildIcs({ ...base, classes: [], coursework: cw }));
    expect(hw).toContain('SUMMARY:Due: HW 1 (Algebra)');
    expect(hw).toContain('DTSTART:20260310T035900Z');
    expect(hw).toContain('DURATION:PT1M');
    expect(hw).toContain('URL:https://canvas/1');
    expect(exam).toContain('DURATION:PT90M');
  });

  it('uses CRLF line endings and a complete calendar wrapper', () => {
    const ics = buildIcs(base);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');
  });
});

describe('buildIcs: an exam or quiz in class takes its place', () => {
  const cw = (id: string, kind: string, due_at: string, extra: object = {}) =>
    ({ id, title: 'Quiz 3', kind, due_at, duration_minutes: null, details: null, canvas_url: null, is_completed: false, class_id: 'c1', className: 'Linear Algebra', ...extra });

  it('skips the class that day on both sides of the March DST change, and fills its slot', () => {
    const ics = buildIcs({ ...base, coursework: [
      cw('q1', 'quiz', '2026-03-04T19:00:00Z'), // Wed 2pm EST
      cw('x1', 'exam', '2026-03-09T18:10:00Z', { title: 'Midterm', duration_minutes: 15 }), // Mon 2:10pm EDT
    ] });
    const [cls, quiz, exam] = events(ics);
    expect(cls).toContain('EXDATE;TZID=America/New_York:20260304T140000,20260309T140000');
    expect(quiz).toContain('SUMMARY:Quiz 3 (Linear Algebra)');
    expect(quiz).toContain('DTSTART:20260304T190000Z');
    expect(quiz).toContain('DURATION:PT65M');
    expect(quiz).toContain('LOCATION:Richards 300');
    expect(exam).toContain('DTSTART:20260309T180000Z');
    expect(exam).toContain('DURATION:PT65M');
  });

  it('still skips the class for a done exam, and keeps it for an exam outside class time', () => {
    const done = events(buildIcs({ ...base, coursework: [cw('x1', 'exam', '2026-03-09T18:00:00Z', { is_completed: true })] }));
    expect(done).toHaveLength(1);
    expect(done[0]).toContain('EXDATE;TZID=America/New_York:20260309T140000');
    const evening = events(buildIcs({ ...base, coursework: [cw('x2', 'exam', '2026-03-09T23:00:00Z', { duration_minutes: 120 })] }));
    expect(evening[0]).not.toContain('EXDATE');
  });
});

describe('text helpers', () => {
  it('escapes special characters', () => {
    expect(escapeText('a\\b;c,d\ne')).toBe('a\\\\b\\;c\\,d\\ne');
  });

  it('folds long lines at 75 octets without splitting characters', () => {
    const line = `SUMMARY:${'é'.repeat(60)}`;
    const folded = foldLine(line);
    const enc = new TextEncoder();
    for (const part of folded.split('\r\n')) expect(enc.encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, '')).toBe(line);
    expect(foldLine('SHORT:x')).toBe('SHORT:x');
  });
});

describe('buildIcs: New York around the 2027 daylight-saving changes', () => {
  const cls = (start_date: string, end_date: string, weekdays: number[], start_time: string, end_time: string) =>
    ({ ...base.classes[0], start_date, end_date, class_patterns: [{ id: 'p1', kind: 'meeting', weekdays, start_time, end_time, location: null }] });
  const done = (occurrence_date: string, occurrence_time: string) => ({ class_id: 'c1', event_id: null, occurrence_date, occurrence_time });
  const one = (input: Partial<IcsInput>) => events(buildIcs({ ...base, ...input }))[0];

  it('a 2pm class is 2pm wall time with a TZID on both sides of 2027-03-14, ending in UTC at the last local day', () => {
    const ev = one({ classes: [cls('2027-01-11', '2027-04-23', [1, 5], '14:00:00', '15:05:00')], completions: [done('2027-03-12', '14:00:00'), done('2027-03-15', '14:00:00')] });
    expect(ev).toContain('DTSTART;TZID=America/New_York:20270111T140000');
    expect(ev).toContain('DURATION:PT65M');
    expect(ev).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,FR;UNTIL=20270424T035959Z');
    expect(ev).toContain('EXDATE;TZID=America/New_York:20270312T140000,20270315T140000');
  });

  it('a 2pm class is 2pm wall time with a TZID on both sides of 2027-11-07', () => {
    const ev = one({ classes: [cls('2027-09-08', '2027-12-10', [1, 5], '14:00:00', '15:05:00')], completions: [done('2027-11-05', '14:00:00'), done('2027-11-08', '14:00:00')] });
    expect(ev).toContain('DTSTART;TZID=America/New_York:20270910T140000');
    expect(ev).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,FR;UNTIL=20271211T045959Z');
    expect(ev).toContain('EXDATE;TZID=America/New_York:20271105T140000,20271108T140000');
  });

  it('meetings at a missing (02:30 on 03-14) or repeated (01:30 on 11-07) time keep that wall time', () => {
    expect(one({ classes: [cls('2027-03-14', '2027-04-23', [0], '02:30:00', '04:00:00')] })).toContain('DTSTART;TZID=America/New_York:20270314T023000');
    expect(one({ classes: [cls('2027-11-07', '2027-12-10', [0], '01:30:00', '02:30:00')] })).toContain('DTSTART;TZID=America/New_York:20271107T013000');
  });

  it('a weekly event at local midnight stays at midnight across 2027-03-14', () => {
    const midnight = { id: 'e1', title: 'Midnight', starts_at: '2027-03-07T05:00:00Z', duration_minutes: 60, repeat: 'weekly', weekdays: [0], repeat_until: '2027-03-28', timezone: null, location: null, notes: null, link: null, is_completed: false };
    const ev = one({ classes: [], events: [midnight], completions: [{ class_id: null, event_id: 'e1', occurrence_date: '2027-03-14' }, { class_id: null, event_id: 'e1', occurrence_date: '2027-03-21' }] });
    expect(ev).toContain('DTSTART;TZID=America/New_York:20270307T000000');
    expect(ev).toContain('RRULE:FREQ=WEEKLY;BYDAY=SU;UNTIL=20270329T035959Z');
    expect(ev).toContain('EXDATE;TZID=America/New_York:20270314T000000,20270321T000000');
  });

  it('a weekly event and a class that start at midnight stop on their end date', () => {
    const meetings = (ev: string) => {
      const [, start] = ev.match(/DTSTART;(?:TZID=America\/New_York|VALUE=DATE):(\d{8})(?:T000000)?/)!;
      const [, days, until] = ev.match(/BYDAY=([A-Z,]+);UNTIL=(\w+)/)!;
      const iso = until.length === 8 ? zonedToUtc(until.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'), '00:00', NY).toISOString() : until.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z');
      const first = start.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3');
      return dateRange(first, addDays(first, 60)).filter((d) =>
        days.split(',').includes(['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][weekdayOf(d)]) && zonedToUtc(d, '00:00', NY).getTime() <= Date.parse(iso));
    };
    const event = { id: 'e1', title: 'Break', starts_at: '2027-03-08T05:00:00Z', duration_minutes: 1440, repeat: 'weekly', weekdays: [1, 2, 3, 4, 5], repeat_until: '2027-03-17', timezone: null, location: null, notes: null, link: null, is_completed: false };
    const days = ['2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11', '2027-03-12', '2027-03-15', '2027-03-16', '2027-03-17'];
    expect(meetings(one({ classes: [], events: [event] }))).toEqual(days);
    expect(meetings(one({ classes: [], events: [{ ...event, duration_minutes: 60 }] }))).toEqual(days);
    expect(meetings(one({ classes: [cls('2027-03-08', '2027-03-17', [1, 2, 3, 4, 5], '00:00:00', '01:00:00')] }))).toEqual(days);
  });

  it('a one-off event at local midnight is its UTC instant', () => {
    const once = { id: 'e2', title: 'Midnight', starts_at: '2027-03-14T05:00:00Z', duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, timezone: null, location: null, notes: null, link: null, is_completed: false };
    expect(one({ classes: [], events: [once] })).toContain('DTSTART:20270314T050000Z');
  });

  it('work due 11:59pm on either change day starts at that local 11:59pm', () => {
    const due = (id: string, due_at: string) => ({ id, title: id, kind: 'assignment', due_at, duration_minutes: null, details: null, canvas_url: null, is_completed: false });
    const [spring, fall] = events(buildIcs({ ...base, classes: [], coursework: [due('spring', '2027-03-15T03:59:00Z'), due('fall', '2027-11-08T04:59:00Z')] }));
    expect(spring).toContain('SUMMARY:Due: spring');
    expect(spring).toContain('DTSTART:20270315T035900Z');
    expect(fall).toContain('DTSTART:20271108T045900Z');
  });

  it('coursework ends by local midnight; an earlier marker stays 15 minutes', () => {
    const cw = (id: string, kind: string, due_at: string, duration_minutes: number | null) => ({ id, title: id, kind, due_at, duration_minutes, details: null, canvas_url: null, is_completed: false });
    const [late, exam, early, canvas] = events(buildIcs({ ...base, classes: [], coursework: [
      cw('late', 'assignment', '2027-03-15T03:59:00Z', null),
      cw('exam', 'exam', '2027-03-15T03:00:00Z', 120),
      cw('early', 'assignment', '2027-03-14T21:00:00Z', null),
      cw('canvas', 'assignment', '2027-03-15T03:59:59Z', null),
    ] }));
    expect(late).toContain('DURATION:PT1M');
    expect(exam).toContain('DURATION:PT60M');
    expect(early).toContain('DURATION:PT15M');
    expect(canvas).toContain('DTSTART:20270315T035900Z');
    expect(canvas).toContain('DURATION:PT1M');
  });
});

describe('buildIcs: timezones', () => {
  const show = { id: 'e1', title: 'Late show', starts_at: '2027-01-13T03:00:00Z', duration_minutes: 60, repeat: 'weekly', weekdays: [2], repeat_until: '2027-03-30', timezone: NY, location: null, notes: null, link: null, is_completed: false };
  const zones = (ics: string) => unfold(ics).split('BEGIN:VTIMEZONE\r\n').slice(1).map((z) => z.split('\r\nEND:VTIMEZONE')[0].split('\r\n'));
  const zone = (tz: string) => zones(buildIcs({ ...base, tz }))[0];

  it('a weekly event repeats in its own timezone, whatever the profile says now', () => {
    const ics = buildIcs({ ...base, tz: 'Europe/London', classes: [], events: [show], completions: [{ class_id: null, event_id: 'e1', occurrence_date: '2027-01-19' }] });
    const [ev] = events(ics);
    expect(ev).toContain('DTSTART;TZID=America/New_York:20270112T220000');
    expect(ev).toContain('RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270331T035959Z');
    expect(ev).toContain('EXDATE;TZID=America/New_York:20270119T220000');
    expect(zones(ics).map((z) => z[0])).toEqual(['TZID:America/New_York']);
  });

  it('defines every timezone it names, once', () => {
    const ics = unfold(buildIcs({ ...base, tz: 'Europe/London', events: [show, { ...show, id: 'e2' }] }));
    const named = new Set([...ics.matchAll(/;TZID=([^:]+):/g)].map((m) => m[1]));
    expect(zones(ics).map((z) => z[0].slice(5)).sort()).toEqual([...named].sort());
    expect(ics.indexOf('END:VTIMEZONE')).toBeLessThan(ics.indexOf('BEGIN:VEVENT'));
  });

  it('gives New York its two yearly changes, starting before the first item', () => {
    expect(zone(NY)).toEqual([
      'TZID:America/New_York',
      'BEGIN:STANDARD', 'DTSTART:20250101T000000', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0500', 'END:STANDARD',
      'BEGIN:DAYLIGHT', 'DTSTART:20250309T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'END:DAYLIGHT',
      'BEGIN:STANDARD', 'DTSTART:20251102T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'END:STANDARD',
    ]);
  });

  it('says last Sunday for London, no change for Kolkata, and lists changes that follow no yearly rule', () => {
    expect(zone('Europe/London').filter((l) => l.startsWith('RRULE'))).toEqual(['RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU']);
    expect(zone('Asia/Kolkata')).toEqual(['TZID:Asia/Kolkata', 'BEGIN:STANDARD', 'DTSTART:20250101T000000', 'TZOFFSETFROM:+0530', 'TZOFFSETTO:+0530', 'END:STANDARD']);
    const morocco = zone('Africa/Casablanca');
    expect(morocco.some((l) => l.startsWith('RRULE'))).toBe(false);
    expect(morocco).toContain('DTSTART:20260215T030000');
  });

  it('repeats no clock change for a timezone that has stopped changing its clocks', () => {
    const vancouver = vtimezone('America/Vancouver', '2026-09-08', new Date('2026-09-01T12:00:00Z'));
    expect(vancouver.some((l) => l.startsWith('RRULE'))).toBe(false);
    expect(vancouver.filter((l) => l.startsWith('DTSTART')).at(-1)).toBe('DTSTART:20260308T020000');
  });
});
