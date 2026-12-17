import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../../shared/time.js';
import { summarize } from './quick-add.js';

const tz = 'America/New_York';
const today = '2026-12-17'; // a Thursday
const at = (date: string, time: string) => zonedToUtc(date, time, tz);

describe('summarize', () => {
  it('event today: no day, shared am/pm collapsed, :00 dropped', () => {
    expect(summarize({ title: 'Lunch with Sam', date: today, location: 'Tatte', start: at(today, '15:00'), end: at(today, '16:00') }, today, tz)).toBe('Lunch with Sam at Tatte 3–4pm');
  });
  it('event this week: short weekday; mixed am/pm kept', () => {
    expect(summarize({ title: 'Lunch with Sam', date: '2026-12-18', start: at('2026-12-18', '11:00'), end: at('2026-12-18', '12:30') }, today, tz)).toBe('Lunch with Sam Fri 11am–12:30pm');
  });
  it('more than 6 days out: month and day', () => {
    expect(summarize({ title: 'Physics midterm', date: '2027-01-13', start: at('2027-01-13', '09:00'), end: at('2027-01-13', '10:00') }, today, tz)).toBe('Physics midterm Jan 13 9–10am');
  });
  it('coursework: due time, or a range for tests', () => {
    expect(summarize({ title: 'Statics homework', date: '2026-12-21', due: true, start: at('2026-12-21', '23:59') }, today, tz)).toBe('Statics homework due Mon 11:59pm');
    expect(summarize({ title: 'Diff eq test', date: '2026-12-18', start: at('2026-12-18', '10:30'), end: at('2026-12-18', '11:35') }, today, tz)).toBe('Diff eq test Fri 10:30–11:35am');
  });
  it('done: title and day only', () => {
    expect(summarize({ title: 'Marked done: MATH 2341', date: '2026-12-21' }, today, tz)).toBe('Marked done: MATH 2341 Mon');
    expect(summarize({ title: 'Marked done: Lunch with Sam', date: today }, today, tz)).toBe('Marked done: Lunch with Sam');
  });
});
