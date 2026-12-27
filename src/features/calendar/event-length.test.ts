import { describe, expect, it } from 'vitest';
import type { Tables } from '../../../shared/database.types';
import { zonedToUtc } from '../../../shared/time';
import { buildItems, type ClassWithPatterns } from './build-items';
import { canResize, draggedEnd } from './event-length';

const NY = 'America/New_York';
const base = { user_id: 'u', created_at: '', updated_at: '' };

const event = (date: string, time: string, minutes: number, row: Partial<Tables<'events'>> = {}): Tables<'events'> => ({
  ...base, id: 'e', title: 'Pottery', starts_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes: minutes, repeat: 'once', weekdays: [], repeat_until: null,
  timezone: NY, color: null, location: null, notes: null, link: null, is_completed: false, completed_at: null, source: 'manual', is_edited: false, ...row,
});
const work = (kind: string, date: string, time: string, minutes: number | null): Tables<'coursework'> => ({
  ...base, id: 'w', class_id: 'c', kind, title: 'Midterm', due_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes: minutes, details: null, progress: null,
  is_completed: false, completed_at: null, source: 'manual', is_edited: false, canvas_assignment_id: null, canvas_url: null, canvas_fingerprint: null,
});
const monday: ClassWithPatterns = {
  ...base, id: 'c', semester_id: 's', name: 'Algebra', color: '#16a34a', start_date: '2026-03-01', end_date: '2026-03-31', teacher: null, teacher_email: null,
  teacher_phone: null, location: null, syllabus_path: null,
  class_patterns: [{ ...base, id: 'p', class_id: 'c', kind: 'meeting', weekdays: [1], start_time: '10:30:00', end_time: '11:35:00', location: null }],
};
const only = (rows: { events?: Tables<'events'>[]; coursework?: Tables<'coursework'>[] }, date: string) =>
  buildItems({ classes: [monday], events: [], coursework: [], completions: [], ...rows }, date, date, NY).find((i) => i.type !== 'class')!;

describe('canResize', () => {
  const resizable = (ev: Tables<'events'>, date: string) => canResize(only({ events: [ev] }, date), date, NY);

  it('is for one-off events, not classes or weekly events', () => {
    expect(resizable(event('2026-03-09', '14:00', 60), '2026-03-09')).toBe(true);
    expect(resizable(event('2026-03-09', '14:00', 60, { repeat: 'weekly', weekdays: [1] }), '2026-03-09')).toBe(false);
    const [meeting] = buildItems({ classes: [monday], events: [], coursework: [], completions: [] }, '2026-03-09', '2026-03-09', NY);
    expect(canResize(meeting, '2026-03-09', NY)).toBe(false);
  });

  it('is on the day an overnight event ends, and an end at midnight belongs to the day before', () => {
    const overnight = event('2026-03-09', '22:00', 240);
    expect(resizable(overnight, '2026-03-09')).toBe(false);
    expect(resizable(overnight, '2026-03-10')).toBe(true);
    expect(resizable(event('2026-03-09', '22:00', 120), '2026-03-09')).toBe(true);
  });

  it('is for an exam with its own length, not due work or an exam in its class’s slot', () => {
    const can = (kind: string, time: string) => canResize(only({ coursework: [work(kind, '2026-03-09', time, null)] }, '2026-03-09'), '2026-03-09', NY);
    expect(can('exam', '18:00')).toBe(true);
    expect(can('exam', '10:30')).toBe(false);
    expect(can('quiz', '10:30')).toBe(false);
    expect(can('quiz', '18:00')).toBe(false);
    expect(can('assignment', '23:59')).toBe(false);
  });
});

describe('draggedEnd', () => {
  const minutes = (ev: Tables<'events'>, part: { date: string; start: number; end: number }, by: number) => {
    const item = only({ events: [ev] }, part.date);
    return (draggedEnd(item, part, by, NY).getTime() - item.startsAt.getTime()) / 60_000;
  };
  const from2pm = (length: number, by: number) => minutes(event('2026-03-10', '14:00', length), { date: '2026-03-10', start: 840, end: 840 + length }, by);

  it('snaps to the quarter hours on the clock, not to steps from the old end', () => {
    expect(from2pm(80, 7)).toBe(90);
    expect(from2pm(80, 22)).toBe(105);
    expect(from2pm(80, -7)).toBe(75);
    expect(from2pm(60, 28)).toBe(90);
  });

  it('keeps an off-the-mark end until the drag is nearer to a quarter hour', () => {
    expect(from2pm(80, 4)).toBe(80);
    expect(from2pm(80, -2)).toBe(80);
    expect(from2pm(60, 7)).toBe(60);
  });

  it('counts from the real end of an event drawn taller than it lasts', () => {
    expect(from2pm(15, 4)).toBe(15);
    expect(from2pm(15, 8)).toBe(30);
    expect(from2pm(15, 30)).toBe(45);
  });

  it('lasts at least 15 minutes and never makes a shorter one longer on the way up', () => {
    expect(from2pm(60, -300)).toBe(15);
    expect(from2pm(10, -30)).toBe(10);
    expect(minutes(event('2026-03-10', '14:10', 60), { date: '2026-03-10', start: 850, end: 910 }, -300)).toBe(20);
  });

  it('stops at midnight, on the days the clocks change too', () => {
    for (const date of ['2026-03-10', '2026-11-01', '2026-03-08']) {
      expect(minutes(event(date, '22:00', 60), { date, start: 1320, end: 1380 }, 500)).toBe(120);
    }
  });

  it('stores the real minutes when the clocks change in between', () => {
    expect(minutes(event('2026-03-08', '01:00', 30), { date: '2026-03-08', start: 60, end: 90 }, 150)).toBe(120);
    expect(minutes(event('2026-11-01', '00:30', 15), { date: '2026-11-01', start: 30, end: 45 }, 135)).toBe(210);
  });

  it('ends after it starts when it starts in the repeated hour', () => {
    const second = event('2026-11-01', '01:00', 90, { starts_at: '2026-11-01T06:00:00Z' });
    expect(minutes(second, { date: '2026-11-01', start: 60, end: 150 }, -60)).toBe(30);
  });

  it('stays in the same repeat of the hour the clocks go back', () => {
    const night = event('2026-11-01', '00:30', 120);
    const pull = (by: number) => minutes(night, { date: '2026-11-01', start: 30, end: 90 }, by);
    expect(pull(15)).toBe(135);
    expect(pull(-15)).toBe(105);
    const early = event('2026-11-01', '00:30', 100);
    expect(minutes(early, { date: '2026-11-01', start: 30, end: 70 }, 35)).toBe(135);
    expect(minutes(event('2026-11-01', '00:30', 60), { date: '2026-11-01', start: 30, end: 90 }, 15)).toBe(75);
  });

  it('changes the end of an overnight event on the day it ends', () => {
    expect(minutes(event('2026-03-09', '22:00', 240), { date: '2026-03-10', start: 0, end: 120 }, 30)).toBe(270);
    expect(minutes(event('2026-03-09', '22:00', 240), { date: '2026-03-10', start: 0, end: 120 }, -300)).toBe(135);
  });

  it('stops an exam where its class starts, since an exam over a class takes the class’s slot', () => {
    const exam = only({ coursework: [work('exam', '2026-03-09', '09:00', 60)] }, '2026-03-09');
    const end = (by: number) => draggedEnd(exam, { date: '2026-03-09', start: 540, end: 600 }, by, NY).toISOString();
    expect(end(15)).toBe(zonedToUtc('2026-03-09', '10:15', NY).toISOString());
    expect(end(90)).toBe(zonedToUtc('2026-03-09', '10:30', NY).toISOString());
  });
});
