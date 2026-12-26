import { describe, expect, it } from 'vitest';
import type { Tables } from '../../../shared/database.types';
import { zonedToUtc } from '../../../shared/time';
import type { CalendarData } from './build-items';
import { canPlan, planInputs, sessionLabel, sessionTitle, startingMinutes } from './plan-inputs';

const NY = 'America/New_York';
const at = (date: string, time: string) => zonedToUtc(date, time, NY);

const work = (over: Partial<Tables<'coursework'>>) =>
  ({ id: 'w', class_id: 'c', kind: 'assignment', title: 'Essay', due_at: at('2027-03-05', '23:59').toISOString(), duration_minutes: null, is_completed: false, ...over }) as Tables<'coursework'>;

const event = (id: string, title: string, date: string, time: string, minutes: number, done = false) =>
  ({ id, title, starts_at: at(date, time).toISOString(), duration_minutes: minutes, repeat: 'once', weekdays: [], repeat_until: null, color: null, is_completed: done }) as unknown as Tables<'events'>;

const data = (over: Partial<CalendarData>): CalendarData => ({ classes: [], events: [], coursework: [], completions: [], ...over });

const cls = {
  id: 'c', name: 'Math', color: '#123456', start_date: '2027-01-01', end_date: '2027-05-01',
  class_patterns: [{ kind: 'meeting', weekdays: [5], start_time: '10:00', end_time: '11:00' }],
} as unknown as CalendarData['classes'][number];

describe('plan inputs', () => {
  it('offers planning only for unfinished work due later', () => {
    const now = at('2027-03-05', '12:00');
    expect(canPlan(work({}), now)).toBe(true);
    expect(canPlan(work({ is_completed: true }), now)).toBe(false);
    expect(canPlan(work({ due_at: at('2027-03-05', '11:59').toISOString() }), now)).toBe(false);
  });

  it('names sessions and picks starting hours by kind', () => {
    expect([sessionTitle(work({ kind: 'exam' })), sessionTitle(work({ kind: 'quiz' })), sessionTitle(work({})), sessionTitle(work({ kind: 'project' }))])
      .toEqual(['Study for Essay', 'Study for Essay', 'Work on Essay', 'Work on Essay']);
    expect(['assignment', 'quiz', 'exam', 'project'].map((kind) => startingMinutes(kind))).toEqual([120, 120, 360, 360]);
  });

  it('labels a session with one am or pm when both ends share it', () => {
    expect(sessionLabel(at('2027-03-01', '15:00'), at('2027-03-01', '16:30'), NY)).toBe('Mon Mar 1, 3 to 4:30pm');
    expect(sessionLabel(at('2027-03-01', '11:00'), at('2027-03-01', '12:30'), NY)).toBe('Mon Mar 1, 11am to 12:30pm');
  });

  it('blocks unfinished timed things, not markers or done ones', () => {
    const essay = work({});
    const events = [event('a', 'Gym', '2027-03-02', '15:00', 60), event('b', 'Done', '2027-03-03', '15:00', 60, true)];
    const { busy, color } = planInputs(data({ classes: [cls], coursework: [essay], events }), essay, at('2027-03-01', '08:00'), NY);
    expect(busy.map((b) => b.startsAt)).toEqual([at('2027-03-02', '15:00'), at('2027-03-05', '10:00')]);
    expect(color).toBe('#123456');
  });

  it('leaves an all-day event free, even on the 23-hour day', () => {
    const essay = work({ due_at: at('2027-03-15', '23:59').toISOString() });
    const events = [event('a', 'Trip', '2027-03-14', '00:00', 23 * 60)];
    expect(planInputs(data({ events }), essay, at('2027-03-13', '08:00'), NY).busy).toEqual([]);
  });

  it('is due when an in-class quiz takes its meeting', () => {
    const quiz = work({ kind: 'quiz', due_at: at('2027-03-05', '10:30').toISOString() });
    expect(planInputs(data({ classes: [cls], coursework: [quiz] }), quiz, at('2027-03-01', '08:00'), NY).due).toEqual(at('2027-03-05', '10:00'));
  });

  it('counts future time already planned under the same title', () => {
    const essay = work({});
    const events = [event('a', 'Work on Essay', '2027-03-02', '15:00', 90), event('b', 'Work on Essay', '2027-03-03', '15:00', 30), event('c', 'Work on Essay', '2027-02-27', '15:00', 60), event('d', 'Work on Essay 2', '2027-03-02', '18:00', 60)];
    expect(planInputs(data({ events }), essay, at('2027-03-01', '08:00'), NY).planned).toBe(120);
  });
});
