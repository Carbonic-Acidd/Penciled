import { describe, expect, it } from 'vitest';
import type { QuickAddParse } from '../../shared/quick-add.js';
import { zonedToUtc } from '../../shared/time.js';
import type { Snapshot } from './context.js';
import { planAdd, summarize } from './plan-add.js';

const tz = 'America/New_York';
const now = new Date('2027-01-12T15:15:00Z');
const deq = {
  ref: 'c1', color: '#aa0000', id: 'deq', name: 'MATH 2341 Differential Equations', start_date: '2027-01-11', end_date: '2027-04-21',
  patterns: [{ kind: 'meeting', weekdays: [1, 3, 4], start_time: '11:45', end_time: '12:50' }],
};
const snap: Snapshot = {
  tz, today: '2027-01-12', now, semester: { start_date: '2027-01-11', end_date: '2027-04-21' },
  classes: [deq], allClasses: [deq], coursework: [], events: [], completions: [],
  saved: [{ name: 'Exercise', hex: '#00AA00' }],
  past: [{ title: 'Lunch with Sam', starts_at: zonedToUtc('2027-01-05', '12:00', tz).toISOString(), duration_minutes: 45, location: 'Tatte', color: null }],
};
const parse = (o: Partial<QuickAddParse>): QuickAddParse => ({ intent: 'add', title: 'Thing', kind: 'event', date: null, time: null, durationMinutes: null, location: null, ...o });
const add = (o: Partial<QuickAddParse>, text = 'thing', rulesOnly = false, repeat?: { weekdays: number[]; until: string | null }) =>
  planAdd(text, parse(o), parse(o), snap, rulesOnly, repeat);

describe('planAdd', () => {
  it('fills from past events and saved colors', () => {
    expect(add({ title: 'Lunch with Sam', date: '2027-01-15' })).toMatchObject({
      type: 'event', time: '12:00', durationMinutes: 45, location: 'Tatte', filled: ['time', 'duration', 'location'],
      summary: 'Lunch with Sam at Tatte Fri 12–12:45pm',
    });
    expect(add({ title: 'Exercise', date: '2027-01-15', time: '08:00' })).toMatchObject({ color: '#00aa00', filled: ['color'] });
  });

  it('matches a saved color by name when Gemini picked none', () => {
    const party = { ...snap, saved: [{ name: 'Party!', hex: '#9333EA' }] };
    const birthday = parse({ title: 'Birthday party', date: '2027-01-19', color: null });
    expect(planAdd('birthday party for tuesday', birthday, birthday, party, false)).toMatchObject({ color: '#9333ea' });
  });

  it('takes a color said in the sentence over the one used before', () => {
    const past = { ...snap, past: [{ ...snap.past[0], title: 'Trivia', color: '#111111' }] };
    const trivia = parse({ title: 'Trivia', date: '2027-01-19', color: '#7c3aed' });
    expect(planAdd('trivia tuesday', { ...trivia, colorSaid: true }, trivia, past, false)).toMatchObject({ color: '#7c3aed' });
    expect(planAdd('trivia tuesday', trivia, trivia, past, false)).toMatchObject({ color: '#111111' });
  });

  it('splits a place off the title', () => {
    expect(add({ title: 'Party at Nates', location: 'Nates', date: '2027-01-15', time: '20:00' })).toMatchObject({ title: 'Party', location: 'Nates' });
  });

  it('puts a class quiz in that day’s meeting', () => {
    expect(add({ title: 'Diff eq quiz', kind: 'quiz', classId: 'deq', date: '2027-01-13' })).toMatchObject({
      type: 'coursework', time: '11:45', class: { id: 'deq' }, startsAt: zonedToUtc('2027-01-13', '11:45', tz).toISOString(), durationMinutes: null,
    });
  });

  it('refuses a bare title read by the rules', () => {
    expect(() => add({ title: 'Asdf' }, 'asdf', true)).toThrow('Didn’t catch that');
  });

  it('adds a weekly event until the semester ends, starting on the first matching day', () => {
    const plan = add({ title: 'Gym', time: '07:00', date: '2027-01-12' }, 'gym', false, { weekdays: [5, 1, 3], until: null });
    expect(plan).toMatchObject({ type: 'event', date: '2027-01-13', repeat: { weekdays: [1, 3, 5], until: '2027-04-21' } });
    expect(plan.startsAt).toBe(zonedToUtc('2027-01-13', '07:00', tz).toISOString());
    expect(plan.summary).toBe('Gym Mon, Wed, Fri 7–8am until Apr 21');
  });

  it('runs 120 days when there is no semester', () => {
    const plan = planAdd('gym', parse({ title: 'Gym', time: '07:00' }), parse({}), { ...snap, semester: null }, false, { weekdays: [2], until: null });
    expect(plan).toMatchObject({ date: '2027-01-12', repeat: { weekdays: [2], until: '2027-05-12' } });
  });

  it('puts an untimed event typed after 11pm at midnight tomorrow', () => {
    const late = { ...snap, today: '2026-12-23', now: zonedToUtc('2026-12-23', '23:20', tz) };
    for (const date of [null, '2026-12-23']) {
      const plan = planAdd('call mom', parse({ title: 'Call mom', date, durationMinutes: 30 }), parse({}), late, false);
      expect(plan).toMatchObject({ date: '2026-12-24', time: '00:00', startsAt: zonedToUtc('2026-12-24', '00:00', tz).toISOString() });
    }
  });

  it('refuses a repeat that ends before its first day', () => {
    expect(() => add({ title: 'Gym', time: '07:00' }, 'gym', false, { weekdays: [5], until: '2027-01-13' })).toThrow('ends before');
  });
});

describe('summarize', () => {
  it('drops the day for today', () => {
    expect(summarize({ title: 'Lunch', date: '2027-01-12' }, '2027-01-12', tz)).toBe('Lunch');
  });
});

describe('planAdd refusals', () => {
  it('tags a bare title read by the rules as unclear', () => {
    let error: unknown;
    try {
      add({ title: 'Asdf' }, 'asdf', true);
    } catch (e) {
      error = e;
    }
    expect(error).toMatchObject({ status: 422, code: 'unclear' });
  });
});
