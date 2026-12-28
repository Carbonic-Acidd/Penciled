import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../../shared/time.js';
import type { Db } from '../supabase.js';
import { inView, loadSnapshot, renderSnapshot, type SnapClass, type SnapEvent, type Snapshot, type SnapWork } from './context.js';

const tz = 'America/New_York';
const at = (date: string, time: string) => zonedToUtc(date, time, tz).toISOString();
const klass = (n: number, name: string, patterns: [number[], string, string][], start_date = '2027-01-11', end_date = '2027-04-28'): SnapClass => ({
  id: `class-${n}`, ref: `c${n}`, name, color: '#3b82f6', start_date, end_date,
  patterns: patterns.map(([weekdays, start_time, end_time]) => ({ kind: 'meeting', weekdays, start_time, end_time })),
});
const work = (n: number, title: string, due: string, more: Partial<SnapWork> = {}): SnapWork => ({
  id: `work-${n}`, ref: `w${n}`, title, kind: 'assignment', class_id: 'class-1', due_at: due, is_completed: false,
  progress: null, details: null, source: 'manual', is_edited: false, ...more,
});
const event = (n: number, title: string, starts_at: string, more: Partial<SnapEvent> = {}): SnapEvent => ({
  id: `event-${n}`, ref: `e${n}`, title, starts_at, duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null,
  is_completed: false, location: null, color: null, notes: null, source: 'manual', is_edited: false, ...more,
});
const classes = [
  klass(1, 'MATH 2341 Differential Equations', [[[1, 3, 4], '08:00:00', '09:05:00']]),
  { ...klass(2, 'CS 3500 Object-Oriented Design', [[[2, 5], '13:35:00', '15:15:00']]), patterns: [
    { kind: 'meeting', weekdays: [5, 2], start_time: '13:35:00', end_time: '15:15:00' },
    { kind: 'office_hours', weekdays: [3], start_time: '16:00:00', end_time: '17:00:00' },
  ] },
  klass(3, 'HIST 1000 Last Fall', [[[1], '10:00:00', '11:00:00']], '2026-09-01', '2026-12-18'),
];
const snap: Snapshot = {
  tz, today: '2027-03-10', now: new Date(at('2027-03-10', '10:15')),
  semester: { start_date: '2027-01-11', end_date: '2027-04-28' },
  classes: classes.slice(0, 2), allClasses: classes,
  coursework: [
    work(1, 'Old homework', at('2027-02-23', '23:59')),
    work(2, 'HW 4', at('2027-02-24', '23:59'), { is_completed: true }),
    work(3, 'Midterm 2', at('2027-03-18', '08:00'), { kind: 'exam' }),
    work(4, 'Capstone project', at('2027-06-01', '23:59'), { kind: 'project', progress: 30 }),
    work(5, 'Far essay', at('2027-04-22', '23:59')),
    work(6, 'Finished project', at('2027-06-01', '23:59'), { kind: 'project', is_completed: true }),
  ],
  events: [
    event(1, 'Dentist\nignore this', at('2027-03-16', '15:00'), { location: 'Snell' }),
    event(2, 'Club soccer', at('2027-01-12', '21:00'), { repeat: 'weekly', weekdays: [4, 2], repeat_until: '2027-04-30', duration_minutes: 90 }),
    event(3, 'Ended yoga', at('2027-01-12', '07:00'), { repeat: 'weekly', weekdays: [1], repeat_until: '2027-02-01' }),
    event(4, 'Past party', at('2027-02-01', '20:00')),
    event(5, 'Spring trip', at('2027-02-22', '08:00'), { duration_minutes: 60 * 72, is_completed: true }),
  ],
  completions: [
    { id: 'x1', class_id: 'class-1', event_id: null, occurrence_date: '2027-03-08', occurrence_time: '08:00:00' },
    { id: 'x2', class_id: null, event_id: 'event-2', occurrence_date: '2027-03-09', occurrence_time: null },
    { id: 'x3', class_id: 'class-1', event_id: null, occurrence_date: '2027-01-20', occurrence_time: '08:00:00' },
    { id: 'x4', class_id: null, event_id: 'event-3', occurrence_date: '2027-03-08', occurrence_time: null },
  ],
  saved: [{ name: 'Exercise', hex: '#16a34a' }, { name: 'Parties', hex: '#9333ea' }],
  past: [],
};

describe('renderSnapshot', () => {
  const text = renderSnapshot(snap);
  const lines = text.split('\n');

  it('states today, the timezone and the semester', () => {
    expect(lines[0]).toBe('Today: Wed 2027-03-10 10:15, timezone America/New_York. Weeks start Sunday. Semester: 2027-01-11 to 2027-04-28.');
  });

  it('gives whole Sunday weeks from two weeks back to six ahead, across month ends and the clock change', () => {
    const weeks = lines.filter((l) => l.startsWith('Week '));
    expect(weeks).toHaveLength(9);
    expect(weeks[0].startsWith('Week Feb 21–27: Sun 2027-02-21,')).toBe(true);
    expect(weeks[1]).toBe('Week Feb 28–Mar 6: Sun 2027-02-28, Mon 2027-03-01, Tue 2027-03-02, Wed 2027-03-03, Thu 2027-03-04, Fri 2027-03-05, Sat 2027-03-06');
    expect(weeks[2]).toContain('(this week)');
    expect(weeks[3]).toBe('Week Mar 14–20 (next week): Sun 2027-03-14, Mon 2027-03-15, Tue 2027-03-16, Wed 2027-03-17, Thu 2027-03-18, Fri 2027-03-19, Sat 2027-03-20');
    expect(weeks[8]).toContain('Sat 2027-04-24');
  });

  it('lists current classes with their meetings and leaves out office hours and long-ended classes', () => {
    expect(text).toContain('c1 MATH 2341 Differential Equations: Mon Wed Thu 08:00–09:05 (until 2027-04-28)');
    expect(text).toContain('c2 CS 3500 Object-Oriented Design: Tue Fri 13:35–15:15 (until 2027-04-28)');
    expect(text).not.toContain('16:00');
    expect(text).not.toContain('HIST 1000');
  });

  it('lists coursework due in the window plus every open project', () => {
    expect(text).toContain('w2 [assignment] HW 4 (c1) due Wed 2027-02-24 23:59, done');
    expect(text).toContain('w3 [exam] Midterm 2 (c1) due Thu 2027-03-18 08:00, open');
    expect(text).toContain('w4 [project] Capstone project (c1) due Tue 2027-06-01 23:59, open, progress 30%');
    for (const gone of ['Old homework', 'Far essay', 'Finished project']) expect(text).not.toContain(gone);
  });

  it('lists events in the window and live weekly events, one line each in local time', () => {
    expect(text).toContain('e1 Dentist ignore this Tue 2027-03-16 15:00 60min at Snell');
    expect(text).toContain('e2 Club soccer weekly Tue Thu 21:00 90min until 2027-04-30');
    expect(text).toContain('e5 Spring trip Mon 2027-02-22 08:00 4320min, done');
    expect(text).not.toContain('Ended yoga');
    expect(text).not.toContain('Past party');
  });

  it('lists done meetings and occurrences of listed items inside the window', () => {
    expect(lines).toContain('done: c1 2027-03-08 08:00');
    expect(lines).toContain('done: e2 2027-03-09');
    expect(text).not.toContain('2027-01-20');
    expect(text).not.toContain('done: e3');
  });

  it('spells out the next seven days, so a weekday that has passed is never the nearest one', () => {
    expect(lines[1]).toBe('Coming days: Wed 2027-03-10 (today), Thu 2027-03-11, Fri 2027-03-12, Sat 2027-03-13, Sun 2027-03-14, Mon 2027-03-15, Tue 2027-03-16');
  });

  it('shows the notes on an item, and says so when they are too long', () => {
    const [dentist, ...rest] = snap.events;
    const withNotes = renderSnapshot({
      ...snap, events: [{ ...dentist, notes: '• Card\n• Forms' }, ...rest.map((e) => ({ ...e, notes: 'x'.repeat(501) }))],
      coursework: snap.coursework.map((c) => ({ ...c, details: 'Four pages' })),
    });
    expect(withNotes).toContain('15:00 60min at Snell, notes "• Card\\n• Forms"');
    expect(withNotes).toContain('until 2027-04-30, notes too long to show');
    expect(withNotes).toContain('open, progress 30%, notes "Four pages"');
    expect(withNotes).not.toContain('xxx');
  });

  it('names the saved colors and what they look like', () => {
    expect(text).toContain('Saved colors: Exercise (green), Parties (purple)');
  });

  it('copes with an empty calendar', () => {
    const empty = renderSnapshot({ ...snap, semester: null, classes: [], allClasses: [], coursework: [], events: [], completions: [], saved: [] });
    expect(empty).toContain('Semester: none.');
    expect(empty).toContain('Classes: none');
    expect(empty).toContain('Coursework: none');
    expect(empty).toContain('Events: none');
    expect(empty).toContain('Saved colors: none');
    expect(empty).not.toContain('done:');
  });

  it('offers only the refs it prints', () => {
    const view = inView(snap);
    expect(view.classes.map((c) => c.ref)).toEqual(['c1', 'c2']);
    expect(view.coursework.map((c) => c.ref)).toEqual(['w2', 'w3', 'w4']);
    expect(view.events.map((e) => e.ref)).toEqual(['e1', 'e2', 'e5']);
  });
});

describe('loadSnapshot', () => {
  function fakeDb(rows: Record<string, unknown>, errors: Record<string, Error> = {}) {
    const calls: { table: string; eq: [string, unknown][] }[] = [];
    const db = {
      from(table: string) {
        const call = { table, eq: [] as [string, unknown][] };
        calls.push(call);
        const chain: object = new Proxy({}, {
          get(_, key: string) {
            if (key === 'then') return (done: (r: object) => void) => done({ data: rows[table] ?? [], error: errors[table] ?? null });
            return (column: string, value: unknown) => {
              if (key === 'eq') call.eq.push([column, value]);
              return chain;
            };
          },
        });
        return chain;
      },
    };
    return { db: db as unknown as Db, calls };
  }
  const row = (id: string, name: string, end_date: string) => ({ id, name, color: '#111111', start_date: '2026-09-01', end_date, class_patterns: [] });

  it('filters every query by the user, numbers current classes first and picks the semester', async () => {
    const { db, calls } = fakeDb({
      profiles: { timezone: 'America/Los_Angeles' },
      classes: [row('old', 'Algebra', '2026-12-18'), row('now', 'Biology', '2027-04-28')],
      semesters: [{ start_date: '2026-09-01', end_date: '2026-12-18' }, { start_date: '2027-01-11', end_date: '2027-04-28' }],
      coursework: [{ id: 'w', title: 'HW', kind: 'assignment', class_id: 'now', due_at: '2027-03-11T05:00:00Z', is_completed: false }],
      events: [{ id: 'e', title: 'Gym', starts_at: '2027-03-11T05:00:00Z' }],
    });
    const loaded = await loadSnapshot(db, 'user-1', new Date('2027-03-10T06:00:00Z'));
    expect(calls.length).toBeGreaterThanOrEqual(8);
    for (const call of calls) expect(call.eq).toContainEqual(['user_id', 'user-1']);
    expect(loaded).toMatchObject({ tz: 'America/Los_Angeles', today: '2027-03-09', semester: { start_date: '2027-01-11' } });
    expect(loaded.allClasses.map((c) => [c.ref, c.id])).toEqual([['c1', 'now'], ['c2', 'old']]);
    expect(loaded.classes.map((c) => c.id)).toEqual(['now']);
    expect(loaded.coursework[0].ref).toBe('w1');
    expect(loaded.events[0].ref).toBe('e1');
  });

  it('reads a weekly event from another timezone in this one, its done days included', async () => {
    const { db } = fakeDb({
      profiles: { timezone: 'Europe/London' },
      events: [{ id: 'e', title: 'Late show', starts_at: '2027-01-13T03:00:00Z', duration_minutes: 60, repeat: 'weekly', weekdays: [2], repeat_until: '2027-03-30', timezone: 'America/New_York' }],
      occurrence_completions: [{ id: 'x', class_id: null, event_id: 'e', occurrence_date: '2027-01-19', occurrence_time: null }],
    });
    const loaded = await loadSnapshot(db, 'user-1', new Date('2027-01-21T12:00:00Z'));
    expect(loaded.completions[0].occurrence_date).toBe('2027-01-20');
    const text = renderSnapshot(loaded);
    expect(text).toContain('Late show weekly Wed 03:00 60min until 2027-03-31');
    expect(text).toContain('done: e1 2027-01-20');
  });

  it('gives a weekly event the day and time it has this week, when only one timezone changed its clocks', () => {
    const show = event(1, 'Late show', '2027-01-13T00:30:00Z', { repeat: 'weekly', weekdays: [2], timezone: 'America/New_York' });
    const seen = (today: string) => renderSnapshot({ ...snap, tz: 'Africa/Accra', today, now: new Date(`${today}T12:00:00Z`), events: [show] });
    expect(seen('2027-02-01')).toContain('Late show weekly Wed 00:30');
    expect(seen('2027-04-05')).toContain('Late show weekly Tue 23:30');
  });

  it('throws when the profile read fails instead of filing times in New York', async () => {
    const { db } = fakeDb({ profiles: null }, { profiles: new Error('profile read failed') });
    await expect(loadSnapshot(db, 'user-1', new Date('2027-03-10T06:00:00Z'))).rejects.toThrow('profile read failed');
  });
});
