import { describe, expect, it } from 'vitest';
import { stripTrigger } from '../../shared/quick-add.js';
import { parseRule } from './parse-rule.js';

const NY = 'America/New_York';
const now = new Date('2026-12-15T15:00:00Z'); // Tue Dec 15, 10am in New York

describe('stripTrigger', () => {
  it('strips only add/create/schedule, never generate', () => {
    expect(stripTrigger('Add dentist Friday')).toBe('dentist Friday');
    expect(stripTrigger('create: standup')).toBe('standup');
    expect(stripTrigger('Schedule call')).toBe('call');
    expect(stripTrigger('Generate club meeting')).toBe('Generate club meeting');
    expect(stripTrigger('Address book cleanup')).toBe('Address book cleanup');
  });
});

describe('parseRule', () => {
  it('keeps "Generate" in the title (it is a club name)', () => {
    expect(parseRule('Generate club meeting Wednesday 7pm in Curry', now, NY)).toEqual({
      intent: 'add', title: 'Generate club meeting', kind: 'event', date: '2026-12-16', time: '19:00', durationMinutes: null, location: 'Curry',
    });
  });

  it('parses the PRD example with "on" and a duration', () => {
    expect(parseRule('Generate club meeting on Wednesday 7pm for one hour in Curry.', now, NY)).toMatchObject({
      title: 'Generate club meeting', date: '2026-12-16', time: '19:00', durationMinutes: 60, location: 'Curry',
    });
  });

  it('handles "at" locations, minutes and a stripped trigger', () => {
    expect(parseRule('Add dinner with Sam at Tatte Friday 6:30pm for 90 minutes', now, NY)).toMatchObject({
      title: 'Dinner with Sam', date: '2026-12-18', time: '18:30', durationMinutes: 90, location: 'Tatte',
    });
  });

  it('understands half hours and time ranges', () => {
    expect(parseRule('Coffee chat tomorrow 3pm for half an hour', now, NY)).toMatchObject({ date: '2026-12-16', time: '15:00', durationMinutes: 30 });
    expect(parseRule('Review session Thursday 5-7pm', now, NY)).toMatchObject({ date: '2026-12-17', time: '17:00', durationMinutes: 120 });
  });

  it('leaves date and time empty when not given', () => {
    expect(parseRule('Barkada practice', now, NY)).toEqual({
      intent: 'add', title: 'Barkada practice', kind: 'event', date: null, time: null, durationMinutes: null, location: null,
    });
  });

  it('detects coursework kinds', () => {
    expect(parseRule('Physics midterm Jan 13 6pm', now, NY)).toMatchObject({ kind: 'exam', date: '2027-01-13', time: '18:00' });
    expect(parseRule('Linear algebra homework due Friday', now, NY)).toMatchObject({ kind: 'assignment', date: '2026-12-18', time: null });
  });

  it('reads "test" as an exam and drops an "I have a" lead-in', () => {
    expect(parseRule('I have a diff eq test on friday', now, NY)).toMatchObject({ intent: 'add', title: 'Diff eq test', kind: 'exam', date: '2026-12-18', time: null });
  });

  it('leaves the time empty for coursework due "night" or "tonight"', () => {
    expect(parseRule('Statics homework due thursday night', now, NY)).toMatchObject({ kind: 'assignment', date: '2026-12-17', time: null });
    expect(parseRule('Statics homework due tonight', now, NY)).toMatchObject({ kind: 'assignment', date: '2026-12-15', time: null });
  });

  it('reads cancellations and finished work as done', () => {
    expect(parseRule('diff eq class was canceled on monday', now, NY)).toMatchObject({ intent: 'done', title: 'Diff eq class', kind: 'event', date: '2026-12-21' });
    expect(parseRule('I finished my statics homework', now, NY)).toMatchObject({ intent: 'done', title: 'Statics homework', kind: 'assignment', date: null });
    expect(parseRule('No diff eq class tomorrow', now, NY)).toMatchObject({ intent: 'done', title: 'Diff eq class', date: '2026-12-16' });
    expect(parseRule('engw 1111 portfolio project done', now, NY)).toMatchObject({ intent: 'done', title: 'Engw 1111 portfolio project', kind: 'project' });
  });

  it('flags empty and filler input as unclear, keeps short real names', () => {
    for (const text of ['?!', 'um', 'uh okay so like', 'ab', 'add']) expect(parseRule(text, now, NY).intent).toBe('unclear');
    expect(parseRule('Dentist', now, NY).intent).toBe('add');
    expect(parseRule('Barkada practice', now, NY).intent).toBe('add');
  });
});
