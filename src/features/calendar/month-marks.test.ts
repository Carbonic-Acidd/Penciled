import { describe, expect, it } from 'vitest';
import { buildItems, type CalendarData, type CalendarItem, type ItemType } from './build-items';
import { markShape, packMarks } from './month-marks';

const base = { user_id: 'u', created_at: '', updated_at: '' };
let n = 0;
/** An item of the given type at 9:00 + `minute` minutes (time order matters for packing). */
const item = (type: ItemType, minute = n): CalendarItem => ({
  key: `${type}-${++n}`, type, itemId: `${type}-${n}`, title: type, color: '#000', date: '2026-03-09', startsAt: new Date(Date.UTC(2026, 2, 9, 13, minute)),
  endsAt: null, isMarker: false, isCompleted: false, location: null,
});
const many = (type: ItemType, count: number) => Array.from({ length: count }, () => item(type));
const shapes = (rows: CalendarItem[][]) => rows.map((r) => r.map((i) => markShape(i)));

describe('markShape', () => {
  it('draws classes and events as bars, exams and quizzes as diamonds, assignments and projects as dots', () => {
    const types: ItemType[] = ['class', 'event', 'exam', 'quiz', 'assignment', 'project'];
    expect(types.map((t) => markShape(item(t)))).toEqual(['bar', 'bar', 'diamond', 'diamond', 'dot', 'dot']);
  });

  it('draws a quiz or exam that takes a class meeting’s place as a diamond, with no bar for the class', () => {
    const cls = {
      ...base, id: 'c1', semester_id: 's', name: 'Algebra', color: '#16a34a', start_date: '2026-03-01', end_date: '2026-03-31',
      teacher: null, teacher_email: null, teacher_phone: null, location: null, syllabus_path: null, grade_weights: null,
      class_patterns: [{ ...base, id: 'p1', class_id: 'c1', kind: 'meeting', weekdays: [1], start_time: '10:30:00', end_time: '11:35:00', location: null }],
    };
    const cw = (id: string, kind: string) => ({
      ...base, id, class_id: 'c1', kind, title: kind, due_at: '2026-03-09T14:30:00Z', duration_minutes: null, details: null, progress: null,
      is_completed: false, completed_at: null, source: 'manual', is_edited: false, canvas_assignment_id: null, canvas_url: null, canvas_fingerprint: null, score: null,
    });
    for (const kind of ['quiz', 'exam']) {
      const data: CalendarData = { classes: [cls], events: [], coursework: [cw('w1', kind)], completions: [] };
      const day = buildItems(data, '2026-03-09', '2026-03-09', 'America/New_York');
      expect(day.map((i) => [i.type, i.isMarker])).toEqual([[kind, false]]); // a block in week/day…
      expect(packMarks(day)).toMatchObject({ rows: [[{ type: kind }]], bars: [], more: 0 }); // …but a diamond in the phone month
    }
  });
});

describe('packMarks', () => {
  it('puts up to four small marks on a line, diamonds first, then dots, each in time order', () => {
    const late = item('quiz', 50);
    const early = item('exam', 10);
    const hw = item('assignment', 0);
    const { rows } = packMarks([hw, late, ...many('project', 3), early]);
    expect(shapes(rows)).toEqual([['diamond', 'diamond', 'dot', 'dot'], ['dot', 'dot']]);
    expect(rows[0].slice(0, 3)).toEqual([early, late, hw]);
  });

  it('fits a busy day without "+N": 8 due items and 2 classes', () => {
    const packed = packMarks([...many('assignment', 5), ...many('quiz', 3), ...many('class', 2)]);
    expect(packed.rows.flat()).toHaveLength(8);
    expect(packed.bars).toHaveLength(2);
    expect(packed.more).toBe(0);
  });

  it('gives bars every line when there is no due work', () => {
    expect(packMarks(many('event', 4))).toMatchObject({ rows: [], more: 0 });
    expect(packMarks(many('event', 4)).bars).toHaveLength(4);
  });

  it('keeps two lines for deadlines when the day is full, and bars get the rest', () => {
    const packed = packMarks([...many('assignment', 12), ...many('class', 3)]);
    expect(packed.rows.map((r) => r.length)).toEqual([4, 4]);
    expect(packed.bars).toHaveLength(2);
    expect(packed.more).toBe(5);
  });

  it('lets due work use the lines bars leave free', () => {
    const packed = packMarks([...many('assignment', 14), item('class')]);
    expect(packed.rows.map((r) => r.length)).toEqual([4, 4, 4]);
    expect(packed.bars).toHaveLength(1);
    expect(packed.more).toBe(2);
  });

  it('never says "+1": the one item left out is shown in its place', () => {
    expect(packMarks(many('class', 5))).toMatchObject({ more: 0 });
    expect(packMarks(many('class', 5)).bars).toHaveLength(5);
    const nine = packMarks([...many('assignment', 9), ...many('event', 2)]);
    expect(nine.more).toBe(0);
    expect(nine.rows.flat()).toHaveLength(9);
  });
});
