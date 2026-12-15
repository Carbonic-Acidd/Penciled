import { describe, expect, it } from 'vitest';
import { SAMPLE_SYLLABUS } from '../../tests/fixtures/make-pdf.js';
import { extractRule, timeRange } from './extract-rule.js';

describe('timeRange', () => {
  it('reads common office-hour formats', () => {
    expect(timeRange('2:00-3:30pm')).toEqual(['14:00', '15:30']);
    expect(timeRange('11-1pm')).toEqual(['11:00', '13:00']);
    expect(timeRange('10am to 12pm')).toEqual(['10:00', '12:00']);
    expect(timeRange('no times here')).toBeNull();
  });
});

describe('extractRule', () => {
  const result = extractRule(SAMPLE_SYLLABUS.join('\n'), '2027-01-07');

  it('finds teacher contact details', () => {
    expect(result).toMatchObject({ teacher: 'Dr. Priya Patel', teacherEmail: 'p.patel@northeastern.edu', teacherPhone: '(617) 373-2000' });
  });

  it('finds office hours with days, times and location', () => {
    expect(result.officeHours).toEqual([{ weekdays: [1, 3], startTime: '14:00', endTime: '15:30', location: 'Dana 210' }]);
  });

  it('finds exam dates in the term, skipping the grading line', () => {
    expect(result.exams).toEqual([
      { title: 'Midterm 1', date: '2027-02-18', time: '18:00', durationMinutes: 90 },
      { title: 'Midterm 2', date: '2027-03-25', time: '18:00', durationMinutes: 90 },
      { title: 'Final Exam', date: '2027-04-27', time: '10:30', durationMinutes: 120 },
    ]);
  });

  it('returns empty results for text with nothing in it', () => {
    expect(extractRule('Welcome to the course!', '2027-01-07')).toEqual({ teacher: null, teacherEmail: null, teacherPhone: null, officeHours: [], exams: [] });
  });
});
