import { describe, expect, it } from 'vitest';
import { buildEntries, matchEntries, type FindData } from './find-matches';

const NY = 'America/New_York';
const NOW = new Date('2026-03-11T16:00:00Z');

type ClassRow = FindData['classes'][number];
type Work = FindData['coursework'][number];
type EventRow = FindData['events'][number];

const cls = (c: Partial<ClassRow> = {}): ClassRow => ({
  id: 'math', name: 'MATH 2331 Linear Algebra', location: 'Richards 300', color: '#16a34a', start_date: '2026-01-07', end_date: '2026-04-20',
  class_patterns: [{ kind: 'meeting', weekdays: [1, 3, 4], start_time: '10:30:00', end_time: '11:35:00', location: null }], ...c,
});
const work = (w: Partial<Work> = {}): Work => ({
  id: 'w', class_id: 'math', kind: 'assignment', title: 'Homework', due_at: '2026-03-20T03:59:00Z', duration_minutes: null, details: null, is_completed: false, ...w,
});
const event = (e: Partial<EventRow> = {}): EventRow => ({
  id: 'e', title: 'Dentist', starts_at: '2026-03-20T18:00:00Z', duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, timezone: null, color: null, location: null, notes: null, is_completed: false, ...e,
});
const practice = (e: Partial<EventRow> = {}) => event({ id: 'p', title: 'Practice', starts_at: '2026-02-04T01:00:00Z', duration_minutes: 90, repeat: 'weekly', weekdays: [2, 6], location: 'Marino', ...e });

function find(query: string, data: Partial<FindData>, now = NOW, tz = NY) {
  const all = { classes: [cls()], coursework: [], events: [], completions: [], ...data };
  return matchEntries(buildEntries(all, { tz, now, view: 'month' }), query);
}
const titles = (query: string, data: Partial<FindData>) => find(query, data).map((e) => e.title);

describe('matching', () => {
  it('ignores case and accents on both sides', () => {
    const events = [event({ title: 'Café crawl' }), event({ id: 'e2', title: 'José’s party' })];
    expect(titles('CAFE', { events })).toEqual(['Café crawl']);
    expect(titles('josé\'s', { events })).toEqual(['José’s party']);
    expect(titles('jose', { events })).toEqual(['José’s party']);
  });

  it('needs every word, each from any of the title, class, location and notes', () => {
    const coursework = [work({ title: 'Final exam', details: 'Bring one page of notes' }), work({ id: 'w2', title: 'Homework 4' })];
    expect(titles('linear final', { coursework })).toEqual(['Final exam']);
    expect(titles('final page', { coursework })).toEqual(['Final exam']);
    expect(titles('final homework', { coursework })).toEqual([]);
    expect(titles('dentist main', { events: [event({ location: '12 Main St' })] })).toEqual(['Dentist']);
    expect(titles('dentist xray', { events: [event({ notes: 'xray first' })] })).toEqual(['Dentist']);
  });

  it('finds a class once by its name, room or lab room', () => {
    const classes = [cls({ class_patterns: [...cls().class_patterns, { kind: 'meeting', weekdays: [5], start_time: '14:00:00', end_time: '15:00:00', location: 'Snell 033' }] })];
    for (const query of ['algebra', 'richards', 'snell']) expect(titles(query, { classes })).toEqual(['MATH 2331 Linear Algebra']);
  });

  it('keeps apart what the row shows from what it hides', () => {
    const lab = { kind: 'meeting' as const, weekdays: [5], start_time: '14:00:00', end_time: '15:00:00', location: 'Snell 033' };
    const classes = [cls({ class_patterns: [...cls().class_patterns, lab, lab] })];
    expect(find('algebra', { classes })[0]).toMatchObject({ tail: 'Richards 300', hidden: ['Snell 033'] });
    expect(find('homework', { coursework: [work({ details: 'Show work' })] })[0]).toMatchObject({ tail: 'MATH 2331 Linear Algebra', hidden: ['Show work'] });
    expect(find('dentist', { events: [event({ notes: 'xray first' })] })[0]).toMatchObject({ tail: '', hidden: ['xray first'] });
  });

  it('finds nothing for an empty query', () => {
    expect(titles('', {})).toEqual([]);
    expect(titles('   ', {})).toEqual([]);
  });
});

describe('order', () => {
  it('puts matches at the start of a word before matches inside one', () => {
    const events = [event({ id: 'a', title: 'Department lunch', starts_at: '2026-03-12T18:00:00Z' }), event({ id: 'b', title: 'Modern art', starts_at: '2026-05-01T18:00:00Z' })];
    expect(titles('art', { events })).toEqual(['Modern art', 'Department lunch']);
  });

  it('then upcoming before past, each by nearest date', () => {
    const on = (id: string, starts_at: string) => event({ id, title: `Lunch ${id}`, starts_at });
    const events = [on('last year', '2025-03-10T17:00:00Z'), on('yesterday', '2026-03-10T17:00:00Z'), on('june', '2026-06-01T17:00:00Z'), on('tomorrow', '2026-03-12T17:00:00Z')];
    expect(titles('lunch', { events })).toEqual(['Lunch tomorrow', 'Lunch june', 'Lunch yesterday', 'Lunch last year']);
  });

  it('counts what is still going on as upcoming', () => {
    const events = [event({ id: 'later', title: 'Trip later' }), event({ title: 'Trip now', starts_at: '2026-03-10T17:00:00Z', duration_minutes: 2880 })];
    const coursework = [work({ kind: 'exam', title: 'Trip exam', due_at: '2026-03-11T15:30:00Z' }), work({ id: 'w2', title: 'Trip form', due_at: '2026-03-11T15:59:00Z' })];
    expect(titles('trip', { classes: [], events, coursework })).toEqual(['Trip now', 'Trip exam', 'Trip later', 'Trip form']);
  });
});

describe('where a result goes and what it says', () => {
  it('opens coursework on its local day, 11:59pm included', () => {
    const coursework = [work({ due_at: '2026-03-13T03:59:00Z' })];
    expect(find('homework', { coursework })[0]).toMatchObject({
      href: '/?view=month&date=2026-03-12&open=coursework:w', detail: 'Due Thu, Mar 12, 11:59pm, MATH 2331 Linear Algebra', color: '#16a34a', done: false,
    });
    expect(find('homework', { coursework }, NOW, 'Europe/London')[0].href).toContain('date=2026-03-13');
  });

  it('shows the year only when it is not this year in the student’s timezone', () => {
    const coursework = [work({ due_at: '2027-01-01T04:59:00Z' })];
    expect(find('homework', { coursework })[0].detail).toContain('Thu, Dec 31, 11:59pm');
    expect(find('homework', { coursework }, new Date('2027-01-01T06:00:00Z'))[0].detail).toContain('Thu, Dec 31, 2026, 11:59pm');
  });

  it('shows an exam at the class meeting it takes the place of', () => {
    const coursework = [work({ kind: 'exam', title: 'Midterm', due_at: '2026-03-12T14:45:00Z', duration_minutes: 15 })];
    expect(find('midterm', { coursework })[0].detail).toBe('Thu, Mar 12, 10:30am, MATH 2331 Linear Algebra');
  });

  it('marks done coursework and events', () => {
    const [e, w] = find('d', { coursework: [work({ title: 'Draft', is_completed: true })], events: [event({ is_completed: true, starts_at: '2026-03-12T17:00:00Z' })] });
    expect([e.done, w.done]).toEqual([true, true]);
  });

  it('sends a class to its page and says when it next meets', () => {
    expect(find('linear', {})[0]).toMatchObject({ href: '/classes/math', detail: 'Next Thu, Mar 12, 10:30am, Richards 300' });
    expect(find('linear', {}, new Date('2026-03-11T15:00:00Z'))[0].detail).toBe('Next Wed, Mar 11, 10:30am, Richards 300');
  });

  it('says when a class ended, or ends when it has no meetings', () => {
    expect(find('linear', { classes: [cls({ start_date: '2025-09-03', end_date: '2025-12-10' })] })[0].detail).toBe('Ended Wed, Dec 10, 2025, Richards 300');
    expect(find('linear', { classes: [cls({ class_patterns: [] })] })[0].detail).toBe('Ends Mon, Apr 20, Richards 300');
  });
});

describe('weekly events', () => {
  it('show once, at the next occurrence', () => {
    expect(find('practice', { events: [practice()] })).toMatchObject([{ href: '/?view=month&date=2026-03-14&open=event:p:2026-03-14', detail: 'Next Sat, Mar 14, 8pm, Marino' }]);
  });

  it('keep the local time and day across daylight saving', () => {
    const events = [practice({ starts_at: '2026-02-04T04:59:00Z' })];
    expect(find('practice', { events }, new Date('2026-03-04T17:00:00Z'))[0].detail).toBe('Next Sat, Mar 7, 11:59pm, Marino');
    expect(find('practice', { events }, new Date('2026-03-08T17:00:00Z'))[0].detail).toBe('Next Tue, Mar 10, 11:59pm, Marino');
  });

  it('stay on tonight’s until it is over, past midnight too', () => {
    const events = [practice({ starts_at: '2026-02-04T04:00:00Z' })];
    expect(find('practice', { events }, new Date('2026-03-11T04:15:00Z'))[0].href).toContain('open=event:p:2026-03-10');
    expect(find('practice', { events }, new Date('2026-03-11T04:31:00Z'))[0].href).toContain('open=event:p:2026-03-14');
  });

  it('start at the first occurrence when the series is still ahead', () => {
    expect(find('practice', { events: [practice({ starts_at: '2026-09-09T00:00:00Z' })] })[0].href).toContain('open=event:p:2026-09-08');
  });

  it('show the last occurrence once the series is over, as past', () => {
    const events = [practice({ repeat_until: '2026-03-12' }), event({ title: 'Practice room', starts_at: '2026-03-30T17:00:00Z' })];
    expect(find('practice', { events }).map((e) => [e.title, e.href])).toEqual([
      ['Practice room', '/?view=month&date=2026-03-30&open=event:e:2026-03-30'],
      ['Practice', '/?view=month&date=2026-03-10&open=event:p:2026-03-10'],
    ]);
    expect(find('practice', { events })[1].detail).toBe('Ended Tue, Mar 10, 8pm, Marino');
  });

  it('are left out when they never happen, like on the calendar', () => {
    expect(find('practice', { events: [practice({ repeat_until: '2026-02-01' })] })).toEqual([]);
  });

  it('are done when the occurrence shown is', () => {
    const done = (occurrence_date: string) => find('practice', { events: [practice()], completions: [{ event_id: 'p', occurrence_date }] })[0].done;
    expect(done('2026-03-14')).toBe(true);
    expect(done('2026-03-10')).toBe(false);
  });
});

describe('a weekly event from another timezone', () => {
  const show = practice({ starts_at: '2026-03-04T03:00:00Z', duration_minutes: 60, weekdays: [2], timezone: NY });

  it('goes to the day it shows here, done when its own day is marked', () => {
    const data = { classes: [], coursework: [], events: [show], completions: [{ event_id: 'p', occurrence_date: '2026-03-10' }] };
    const [entry] = buildEntries(data, { tz: 'Europe/London', now: new Date('2026-03-09T12:00:00Z'), view: 'day' });
    expect(entry).toMatchObject({ href: '/?view=day&date=2026-03-11&open=event:p:2026-03-11', done: true });
  });

  it('shows its last one once the series is over', () => {
    const data = { classes: [], coursework: [], events: [{ ...show, repeat_until: '2026-03-17' }], completions: [] };
    const [entry] = buildEntries(data, { tz: 'Europe/London', now: new Date('2026-04-09T12:00:00Z'), view: 'day' });
    expect(entry).toMatchObject({ key: 'event:p:2026-03-18', past: true });
  });
});
