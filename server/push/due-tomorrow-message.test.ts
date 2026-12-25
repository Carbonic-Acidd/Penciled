import { describe, expect, it } from 'vitest';
import { dueTomorrowMessage, isGoodHour, type DueWork } from './due-tomorrow-message.js';

const NY = 'America/New_York';
const now = new Date('2027-01-12T23:20:00Z');

const math = {
  id: 'math',
  name: 'MATH 2331 Linear Algebra',
  start_date: '2027-01-04',
  end_date: '2027-04-30',
  class_patterns: [{ kind: 'meeting', weekdays: [3], start_time: '10:30:00', end_time: '11:35:00' }],
};
const cs = { ...math, id: 'cs', name: 'CS 3500 Object-Oriented Design', class_patterns: [] };

function work(title: string, due_at: string, over: Partial<DueWork> = {}): DueWork {
  const classes = over.classes ?? cs;
  return { id: title, title, kind: 'assignment', due_at, duration_minutes: null, classes, class_id: classes.id, ...over };
}

const essay = work('Essay', '2027-01-13T22:00:00Z');
const problemSet = work('Problem set 5', '2027-01-14T04:59:00Z');
const finalExam = work('Final exam', '2027-01-13T20:00:00Z', { kind: 'exam', classes: math });

describe('dueTomorrowMessage', () => {
  it('names one assignment, its time and its class, and opens it', () => {
    expect(dueTomorrowMessage([problemSet], NY, now)).toEqual({
      title: 'Due tomorrow: Problem set 5 at 11:59pm',
      body: 'CS 3500 Object-Oriented Design',
      url: '/?view=day&date=2027-01-13&open=coursework:Problem set 5',
      tag: 'due-2027-01-13',
      ttlSeconds: 20_400,
    });
  });

  it('leads with the exam, then names the rest in time order and opens the day', () => {
    expect(dueTomorrowMessage([essay, problemSet, finalExam], NY, now)).toMatchObject({
      title: 'Tomorrow: Final exam at 3pm',
      body: 'MATH 2331 Linear Algebra\nAlso Essay at 5pm and Problem set 5 at 11:59pm',
      url: '/?view=day&date=2027-01-13',
    });
  });

  it('puts an exam ahead of an earlier quiz, and a quiz ahead of an earlier assignment', () => {
    const quiz = work('Quiz 3', '2027-01-13T17:00:00Z', { kind: 'quiz' });
    const reading = work('Reading', '2027-01-13T13:00:00Z');
    expect(dueTomorrowMessage([reading, quiz, finalExam], NY, now)?.body).toContain('Also Quiz 3 at 12pm and Reading at 8am');
    expect(dueTomorrowMessage([reading, quiz], NY, now)?.title).toBe('Tomorrow: Quiz 3 at 12pm');
  });

  it('shows an exam held in class at the time the class starts, like the calendar', () => {
    const midterm = work('Midterm', '2027-01-13T16:00:00Z', { kind: 'exam', classes: math });
    expect(dueTomorrowMessage([midterm], NY, now)?.title).toBe('Tomorrow: Midterm at 10:30am');
  });

  it('counts what doesn’t fit', () => {
    const many = Array.from({ length: 6 }, (_, i) => work(`Lab ${i + 1}`, `2027-01-13T${15 + i}:00:00Z`));
    expect(dueTomorrowMessage(many, NY, now)).toMatchObject({
      title: 'Due tomorrow: Lab 1 at 10am',
      body: 'CS 3500 Object-Oriented Design\nAlso Lab 2 at 11am, Lab 3 at 12pm, Lab 4 at 1pm and 2 more',
    });
  });

  it('says which class when two items share a title', () => {
    const other = work('Final exam', '2027-01-13T23:00:00Z', { id: 'cs-final', kind: 'exam' });
    expect(dueTomorrowMessage([finalExam, other], NY, now)?.body).toBe('MATH 2331 Linear Algebra\nAlso Final exam (CS\u00a03500) at 6pm');
  });

  it('cuts long names but never the time', () => {
    const long = 'Reflection on the first three chapters of the assigned reading';
    const message = dueTomorrowMessage([work(long, '2027-01-14T04:59:00Z'), work(`${long} again`, '2027-01-14T04:59:00Z')], NY, now);
    expect(message?.title).toBe('Due tomorrow: Reflection on the first three… at 11:59pm');
    expect(message?.body).toContain('Also Reflection on the first three… at 11:59pm');
  });

  it('is nothing when nothing is due, or it’s all due today or later', () => {
    expect(dueTomorrowMessage([], NY, now)).toBeNull();
    expect(dueTomorrowMessage([work('Tonight', '2027-01-13T04:59:00Z'), work('Thursday', '2027-01-14T05:00:00Z')], NY, now)).toBeNull();
  });

  it('goes by the student’s own day', () => {
    const at = work('Problem set 5', '2027-01-14T07:59:00Z');
    expect(dueTomorrowMessage([at], NY, now)).toBeNull();
    expect(dueTomorrowMessage([at], 'America/Los_Angeles', now)?.title).toBe('Due tomorrow: Problem set 5 at 11:59pm');
  });

  it.each([
    ['spring forward', '2027-03-13T23:20:00Z', '2027-03-14T05:00:00Z', '2027-03-15T03:59:00Z', '2027-03-15T04:00:00Z'],
    ['fall back', '2026-10-31T23:20:00Z', '2026-11-01T04:00:00Z', '2026-11-02T04:59:00Z', '2026-11-02T05:00:00Z'],
  ])('keeps the whole day and only that day on %s', (_, at, first, last, next) => {
    const message = dueTomorrowMessage([work('First', first), work('Last', last), work('Next', next)], NY, new Date(at));
    expect(message).toMatchObject({ title: 'Due tomorrow: First at 12am', body: 'CS 3500 Object-Oriented Design\nAlso Last at 11:59pm' });
  });
});

describe('isGoodHour', () => {
  it.each([
    [NY, '2027-01-12T23:00:00Z', true],
    [NY, '2027-07-12T23:59:00Z', true],
    ['America/Los_Angeles', '2027-01-12T23:59:00Z', true],
    ['Pacific/Honolulu', '2027-01-12T23:00:00Z', true],
    ['Europe/London', '2027-01-12T23:00:00Z', false],
    ['Europe/London', '2027-07-12T23:00:00Z', false],
    ['Asia/Tokyo', '2027-01-12T23:00:00Z', false],
    ['America/Sao_Paulo', '2027-01-13T00:59:00Z', true],
    ['America/Sao_Paulo', '2027-01-13T01:00:00Z', false],
  ])('%s at %s: %s', (tz, at, good) => {
    expect(isGoodHour(tz, new Date(at))).toBe(good);
  });
});
