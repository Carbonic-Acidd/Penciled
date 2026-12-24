import { describe, expect, it } from 'vitest';
import type { QuickAddParse } from '../../shared/quick-add.js';
import { zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { chooseMany, prepareDone, spanLabel, type CurrentClass, type DoneCompletion, type DoneCoursework, type DoneEvent } from './plan-done.js';

const tz = 'America/New_York';
const now = new Date('2026-12-10T15:00:00Z');
const at = (date: string, time: string) => zonedToUtc(date, time, tz).toISOString();
const klass = (id: string, name: string, patterns: [number[], string, string][], end_date = '2027-01-30'): CurrentClass => ({
  id, name, start_date: '2026-09-08', end_date, patterns: patterns.map(([weekdays, start_time, end_time]) => ({ kind: 'meeting', weekdays, start_time, end_time })),
});
const classes = [
  klass('deq', 'MATH 2341 Differential Equations and Linear Algebra', [[[1, 3, 4], '08:00', '09:05']]),
  klass('stat', 'CIVE 2221 Statics', [[[2, 5], '09:50', '11:30']]),
  klass('phys', 'PHYS 1151 Physics for Engineering', [[[1, 3, 4], '13:35', '14:40'], [[2], '16:00', '17:40']]),
  klass('old', 'HIST 1100 Old Class', [[[1, 3], '12:00', '13:00']], '2026-12-01'),
];
const events: DoneEvent[] = [
  { id: 'barkada', title: 'Barkada practice', starts_at: at('2026-11-17', '20:00'), duration_minutes: 90, repeat: 'weekly', weekdays: [2, 6], repeat_until: '2027-01-16', is_completed: false },
  { id: 'dentist', title: 'Dentist', starts_at: at('2026-12-15', '10:00'), duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, is_completed: false },
];
const done = (o: Partial<QuickAddParse>): QuickAddParse => ({ intent: 'done', title: 'Classes', kind: 'event', date: null, time: null, durationMinutes: null, location: null, ...o });

function pick(text: string, parsed: QuickAddParse, more: { coursework?: DoneCoursework[]; completions?: DoneCompletion[]; at?: Date } = {}) {
  const when = more.at ?? now;
  return chooseMany({ ...prepareDone(text, parsed, parsed, classes, tz, when), coursework: more.coursework ?? [], events, completions: more.completions ?? [] });
}
const days = (list: { id: string; date: string; times?: string[] }[]) => list.map((c) => `${c.id} ${c.date} ${c.times?.join(',') ?? ''}`.trim());
const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof HttpError) return `${e.status} ${e.message}`;
    throw e;
  }
  return 'no refusal';
};

describe('marking done over several days', () => {
  it('"cancle all my diff eq clases for the week of the 17th": every Diff Eq meeting that week', () => {
    const got = pick('cancle all my diff eq clases for the week of the 17th', done({ title: 'Diff eq clases', date: '2026-12-13', until: '2026-12-19', every: true }));
    expect(days(got)).toEqual(['deq 2026-12-14 08:00', 'deq 2026-12-16 08:00', 'deq 2026-12-17 08:00']);
    expect(got.every((c) => c.type === 'class' && c.perOccurrence && !c.done)).toBe(true);
  });

  it('a class that meets twice on one day gets both meetings that day', () => {
    const got = pick('cancel physics next week', done({ title: 'Physics', date: '2026-12-13', until: '2026-12-19' }));
    expect(days(got)).toEqual(['phys 2026-12-14 13:35', 'phys 2026-12-15 16:00', 'phys 2026-12-16 13:35', 'phys 2026-12-17 13:35']);
  });

  it('in the present tense, meetings that already ended this week are left alone', () => {
    const got = pick('cancel physics this week', done({ title: 'Physics', date: '2026-12-06', until: '2026-12-12' }));
    expect(days(got)).toEqual(['phys 2026-12-10 13:35']);
    expect(refusal(() => pick('cancel diff eq this week', done({ title: 'Diff eq', date: '2026-12-06', until: '2026-12-12' })))).toMatch(/^422 MATH.2341 has no classes left Dec 6–12/);
  });

  it('in the past tense, the whole week counts', () => {
    const got = pick('diff eq was canceled all this week', done({ title: 'Diff eq', date: '2026-12-06', until: '2026-12-12' }));
    expect(days(got)).toEqual(['deq 2026-12-07 08:00', 'deq 2026-12-09 08:00', 'deq 2026-12-10 08:00']);
  });

  it('skips meetings already done and meetings an exam took over', () => {
    const got = pick('cancel diff eq next week', done({ title: 'Diff eq', date: '2026-12-13', until: '2026-12-19' }), {
      completions: [{ class_id: 'deq', event_id: null, occurrence_date: '2026-12-14', occurrence_time: '08:00:00' }],
      coursework: [{ id: 'mid', title: 'Midterm 3', kind: 'exam', class_id: 'deq', due_at: at('2026-12-16', '08:00'), is_completed: false, duration_minutes: 65 }],
    });
    expect(days(got)).toEqual(['deq 2026-12-17 08:00']);
  });

  it('all already done: 409', () => {
    const completions = ['2026-12-14', '2026-12-16', '2026-12-17'].map((d) => ({ class_id: 'deq', event_id: null, occurrence_date: d, occurrence_time: '08:00:00' }));
    expect(refusal(() => pick('cancel diff eq next week', done({ title: 'Diff eq', date: '2026-12-13', until: '2026-12-19' }), { completions }))).toMatch(/^409 MATH.2341 is already done Dec 13–19\.$/);
  });

  it('a class that never meets in the span: says so with the span', () => {
    expect(refusal(() => pick('cancel statics this weekend', done({ title: 'Statics', date: '2026-12-12', until: '2026-12-13' })))).toMatch(/^422 CIVE.2221 doesn’t meet Dec 12–13/);
  });

  it('a weekly event over a span: every practice left', () => {
    const got = pick('skip barkada next week', done({ title: 'Barkada', date: '2026-12-13', until: '2026-12-19' }));
    expect(days(got)).toEqual(['barkada 2026-12-15', 'barkada 2026-12-19']);
  });

  it('a one-off event over a span is just that event', () => {
    expect(days(pick('cancel dentist next week', done({ title: 'Dentist', date: '2026-12-13', until: '2026-12-19' })))).toEqual(['dentist 2026-12-15']);
  });

  it('"cancel all my classes next week": every current class, in time order, never an ended one', () => {
    const got = pick('cancel all my classes next week', done({ title: 'Classes', date: '2026-12-13', until: '2026-12-19', every: true }));
    expect(got).toHaveLength(9);
    expect(new Set(got.map((c) => c.id))).toEqual(new Set(['deq', 'stat', 'phys']));
    expect(got.map((c) => c.startsAt)).toEqual([...got.map((c) => c.startsAt)].sort());
  });

  it('"no classes friday": every class meeting that day', () => {
    const got = pick('no classes friday', done({ title: 'Classes', date: '2026-12-11', every: true }));
    expect(days(got)).toEqual(['stat 2026-12-11 09:50']);
  });

  it('"cancel all my diff eq classes" with no day asks which days', () => {
    expect(refusal(() => pick('cancel all my diff eq classes', done({ title: 'Diff eq classes', every: true })))).toMatch(/^422 Say which days/);
  });

  it('refuses a stretch longer than a month', () => {
    expect(refusal(() => pick('cancel diff eq dec 1 to feb 1', done({ title: 'Diff eq', date: '2026-12-01', until: '2027-02-01' })))).toMatch(/^422 That’s more than 31 days/);
  });

  it('no span and no "all": exactly today’s single pick', () => {
    const got = pick('cancel diff eq monday', done({ title: 'Diff eq', date: '2026-12-14' }));
    expect(days(got)).toEqual(['deq 2026-12-14 08:00']);
  });
});

describe('spanLabel', () => {
  it('reads a day, a stretch in one month, and one across months', () => {
    expect(spanLabel({ from: '2026-12-14', to: '2026-12-14' })).toBe('on Mon, Dec 14');
    expect(spanLabel({ from: '2026-12-13', to: '2026-12-19' })).toBe('Dec 13–19');
    expect(spanLabel({ from: '2026-12-27', to: '2027-01-02' })).toBe('Dec 27–Jan 2');
  });
});

describe('already done over several days', () => {
  const thrown = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e;
    }
    return null;
  };
  const doneRows = (got: { id: string; type: string; date: string; times?: string[] }[]): DoneCompletion[] => got.flatMap((c): DoneCompletion[] =>
    c.type === 'class'
      ? (c.times ?? []).map((t) => ({ class_id: c.id, event_id: null, occurrence_date: c.date, occurrence_time: `${t}:00` }))
      : [{ class_id: null, event_id: c.id, occurrence_date: c.date }]);

  it('names the class', () => {
    const completions = ['2026-12-14', '2026-12-16', '2026-12-17'].map((d) => ({ class_id: 'deq', event_id: null, occurrence_date: d, occurrence_time: '08:00:00' }));
    expect(thrown(() => pick('cancel diff eq next week', done({ title: 'Diff eq', date: '2026-12-13', until: '2026-12-19' }), { completions }))).toMatchObject({
      status: 409, code: 'already_done', subject: expect.stringMatching(/^MATH.2341$/),
    });
  });

  it('names the weekly event', () => {
    const parsed = done({ title: 'Barkada', date: '2026-12-13', until: '2026-12-19' });
    const completions = doneRows(pick('skip barkada next week', parsed));
    expect(thrown(() => pick('skip barkada next week', parsed, { completions }))).toMatchObject({ status: 409, code: 'already_done', subject: 'Barkada practice' });
  });

  it('names every class at once', () => {
    const parsed = done({ title: 'Classes', date: '2026-12-13', until: '2026-12-19', every: true });
    const completions = doneRows(pick('cancel all my classes next week', parsed));
    expect(thrown(() => pick('cancel all my classes next week', parsed, { completions }))).toMatchObject({ status: 409, code: 'already_done', subject: 'Your classes' });
  });
});
