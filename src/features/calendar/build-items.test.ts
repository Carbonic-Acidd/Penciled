import { describe, expect, it } from 'vitest';
import { buildItems, groupByDate, type CalendarData } from './build-items';

const NY = 'America/New_York';
const base = { user_id: 'u', created_at: '', updated_at: '' };

const data: CalendarData = {
  classes: [
    {
      ...base, id: 'c1', semester_id: 's', name: 'Algebra', color: '#16a34a', start_date: '2026-03-01', end_date: '2026-03-31',
      teacher: null, teacher_email: null, teacher_phone: null, location: 'Richards', syllabus_path: null,
      class_patterns: [{ ...base, id: 'p1', class_id: 'c1', kind: 'meeting', weekdays: [1], start_time: '10:30:00', end_time: '11:35:00', location: null }],
    },
  ],
  events: [
    {
      ...base, id: 'e1', title: 'Trip', starts_at: '2026-03-06T19:00:00Z', duration_minutes: 2880, repeat: 'once', weekdays: [], repeat_until: null,
      color: null, location: null, notes: null, link: null, is_completed: false, completed_at: null, source: 'manual', is_edited: false,
    },
  ],
  coursework: [
    {
      ...base, id: 'w1', class_id: 'c1', kind: 'assignment', title: 'HW 5', due_at: '2026-03-10T03:59:00Z', duration_minutes: null, details: null,
      progress: null, is_completed: true, completed_at: null, source: 'canvas', is_edited: false, canvas_assignment_id: 5, canvas_url: null, canvas_fingerprint: null,
    },
  ],
  completions: [{ id: 'x', user_id: 'u', created_at: '', class_id: 'c1', event_id: null, occurrence_date: '2026-03-09', occurrence_time: '10:30:00' }],
};

describe('buildItems', () => {
  const items = buildItems(data, '2026-03-08', '2026-03-14', NY);

  it('marks a completed class meeting only on its date and gives coursework the class color', () => {
    const cls = items.filter((i) => i.type === 'class');
    expect(cls.map((i) => [i.date, i.isCompleted])).toEqual([['2026-03-09', true]]);
    const hw = items.find((i) => i.type === 'assignment')!;
    expect(hw).toMatchObject({ date: '2026-03-09', isMarker: true, isCompleted: true, color: '#16a34a', endsAt: null });
  });

  it('marks only the meeting done when a class meets twice that day', () => {
    const twice = { ...data.classes[0], class_patterns: [...data.classes[0].class_patterns, { ...data.classes[0].class_patterns[0], id: 'p2', start_time: '15:00:00', end_time: '16:05:00' }] };
    const cls = buildItems({ ...data, classes: [twice] }, '2026-03-09', '2026-03-09', NY).filter((i) => i.type === 'class');
    expect(cls.map((i) => [i.time, i.isCompleted])).toEqual([['10:30', true], ['15:00', false]]);
  });

  it('shows a multi-day event on each day it covers', () => {
    const byDate = groupByDate(items, '2026-03-08', '2026-03-14', NY);
    expect(byDate.get('2026-03-08')?.map((i) => i.title)).toEqual(['Trip']);
    expect(byDate.has('2026-03-09') && byDate.get('2026-03-09')!.some((i) => i.title === 'Trip')).toBe(false);
  });

  it('keeps an exam due 11:59pm on its own day', () => {
    const exam = { ...data.coursework[0], id: 'w2', kind: 'exam', due_at: '2026-03-11T03:59:00Z', duration_minutes: 120 };
    const byDate = groupByDate(buildItems({ ...data, coursework: [exam] }, '2026-03-08', '2026-03-14', NY), '2026-03-08', '2026-03-14', NY);
    expect(byDate.get('2026-03-10')?.some((i) => i.type === 'exam')).toBe(true);
    expect(byDate.get('2026-03-11')?.some((i) => i.type === 'exam') ?? false).toBe(false);
  });

  it('gives an event with no color pencil yellow', () => {
    expect(items.find((i) => i.title === 'Trip')?.color).toBe('#fcd056');
  });

  it('hides toggled-off types', () => {
    expect(buildItems(data, '2026-03-08', '2026-03-14', NY, ['class', 'event']).map((i) => i.type)).toEqual(['assignment']);
  });
});

describe('buildItems: an exam or quiz in class takes its place', () => {
  const cw = (id: string, kind: string, due_at: string, extra: object = {}) => ({ ...data.coursework[0], id, kind, due_at, duration_minutes: null, is_completed: false, ...extra });
  const classDays = (coursework: CalendarData['coursework'], hidden: string[] = []) =>
    buildItems({ ...data, completions: [], coursework }, '2026-03-08', '2026-03-21', NY, hidden).filter((i) => i.type === 'class').map((i) => i.date);
  // Algebra meets Mondays 10:30–11:35 (EDT after Mar 8): Mar 9 and Mar 16.

  it('hides the class on the day of an exam in its slot, and only that day', () => {
    expect(classDays([cw('x1', 'exam', '2026-03-09T14:30:00Z', { duration_minutes: 65 })])).toEqual(['2026-03-16']);
  });

  it('draws a quiz in class as a block filling the meeting, with its room', () => {
    const items = buildItems({ ...data, completions: [], coursework: [cw('q1', 'quiz', '2026-03-09T14:40:00Z')] }, '2026-03-08', '2026-03-14', NY);
    expect(items.some((i) => i.type === 'class')).toBe(false);
    expect(items.find((i) => i.type === 'quiz')).toMatchObject({
      isMarker: false, startsAt: new Date('2026-03-09T14:30:00Z'), endsAt: new Date('2026-03-09T15:35:00Z'), location: 'Richards',
    });
  });

  it('draws a short exam in class over the whole meeting', () => {
    const items = buildItems({ ...data, completions: [], coursework: [cw('x1', 'exam', '2026-03-09T14:45:00Z', { duration_minutes: 15 })] }, '2026-03-08', '2026-03-14', NY);
    expect(items.find((i) => i.type === 'exam')).toMatchObject({ startsAt: new Date('2026-03-09T14:30:00Z'), endsAt: new Date('2026-03-09T15:35:00Z') });
  });

  it('keeps the class for an exam outside class time, another class’s exam, or an assignment', () => {
    expect(classDays([cw('x1', 'exam', '2026-03-09T23:00:00Z', { duration_minutes: 120 })])).toEqual(['2026-03-09', '2026-03-16']);
    expect(classDays([cw('x2', 'exam', '2026-03-09T14:30:00Z', { class_id: 'other' })])).toEqual(['2026-03-09', '2026-03-16']);
    expect(classDays([cw('x3', 'assignment', '2026-03-09T14:30:00Z')])).toEqual(['2026-03-09', '2026-03-16']);
  });

  it('still hides the class when the exam is done or exams are filtered out', () => {
    expect(classDays([cw('x1', 'exam', '2026-03-09T14:30:00Z', { is_completed: true })])).toEqual(['2026-03-16']);
    expect(classDays([cw('x1', 'exam', '2026-03-09T14:30:00Z')], ['exam'])).toEqual(['2026-03-16']);
  });
});
