import { describe, expect, it } from 'vitest';
import { buildIcs, escapeText, foldLine, type IcsInput } from './build-ics.js';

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
    expect(ev).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20260425T040000Z'); // end of Apr 24 in EDT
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
  const ev = { id: 'e1', title: 'Club; meeting, weekly', starts_at: '2026-10-29T23:00:00Z', duration_minutes: 60, repeat: 'weekly', weekdays: [4], repeat_until: '2026-11-19', location: null, notes: 'Line 1\nLine 2', link: null, is_completed: false };

  it('weekly events keep their local time across the November DST change', () => {
    const [e] = events(buildIcs({ ...base, classes: [], events: [ev], completions: [{ class_id: null, event_id: 'e1', occurrence_date: '2026-11-05' }] }));
    expect(e).toContain('DTSTART;TZID=America/New_York:20261029T190000'); // 7pm EDT
    expect(e).toContain('RRULE:FREQ=WEEKLY;BYDAY=TH;UNTIL=20261120T050000Z'); // end of Nov 19 in EST
    expect(e).toContain('EXDATE;TZID=America/New_York:20261105T190000'); // still 7pm, now EST
    expect(e).toContain('SUMMARY:Club\\; meeting\\, weekly');
    expect(e).toContain('DESCRIPTION:Line 1\\nLine 2');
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
    expect(hw).toContain('DURATION:PT15M');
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
