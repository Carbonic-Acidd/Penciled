import { describe, expect, it } from 'vitest';
import { SAMPLE_SYLLABUS } from '../../tests/fixtures/make-pdf.js';
import { extractClassRule, extractRule, mergeOfficeHours, timeRange } from './extract-rule.js';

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

  it('finds office hours with days, times and location (the repeated line merges away)', () => {
    expect(mergeOfficeHours(result.officeHours)).toEqual([{ weekdays: [1, 3], startTime: '14:00', endTime: '15:30', location: 'Dana 210' }]);
  });

  it('finds exam dates in the term, skipping the grading line', () => {
    expect(result.exams).toEqual([
      { title: 'Midterm 1', date: '2027-02-18', time: '18:00', durationMinutes: 90 },
      { title: 'Midterm 2', date: '2027-03-25', time: '18:00', durationMinutes: 90 },
      { title: 'Final Exam', date: '2027-04-27', time: '10:30', durationMinutes: 120 },
    ]);
  });

  it('finds dated homework, quizzes and projects, skipping the grading line', () => {
    expect(result.coursework).toEqual([
      { title: 'Homework 3', kind: 'assignment', date: '2027-02-05', time: '23:59' },
      { title: 'Quiz 2', kind: 'quiz', date: '2027-03-04', time: null },
      { title: 'Project proposal', kind: 'project', date: '2027-04-09', time: null },
    ]);
  });

  it('names coursework by its keyword when there is no label', () => {
    const { coursework, exams } = extractRule('Final project presentation due April 20\nHW 4 due Feb 12 at 5pm', '2027-01-07');
    expect(exams).toEqual([]);
    expect(coursework).toEqual([
      { title: 'Project', kind: 'project', date: '2027-04-20', time: null },
      { title: 'HW 4', kind: 'assignment', date: '2027-02-12', time: '17:00' },
    ]);
  });

  it('returns empty results for text with nothing in it', () => {
    expect(extractRule('Welcome to the course!', '2027-01-07')).toEqual({ teacher: null, teacherEmail: null, teacherPhone: null, officeHours: [], exams: [], coursework: [] });
  });
});

describe('mergeOfficeHours', () => {
  const slot = (weekdays: number[], location: string | null = 'Dana 210') => ({ weekdays, startTime: '14:00', endTime: '15:30', location });

  it('merges one-day entries for the same slot into one, weekdays sorted', () => {
    expect(mergeOfficeHours([slot([3]), slot([1]), slot([3])])).toEqual([slot([1, 3])]);
  });

  it('keeps slots with a different location or time apart', () => {
    expect(mergeOfficeHours([slot([1]), slot([3], 'Zoom')])).toEqual([slot([1]), slot([3], 'Zoom')]);
  });

  it('drops slots the class already has at that start time', () => {
    expect(mergeOfficeHours([slot([1]), slot([3])], [{ weekdays: [1, 3, 5], start_time: '14:00:00' }])).toEqual([]);
    expect(mergeOfficeHours([slot([1, 2])], [{ weekdays: [1], start_time: '14:00:00' }])).toEqual([slot([1, 2])]);
    expect(mergeOfficeHours([slot([1])], [{ weekdays: [1], start_time: '10:00:00' }])).toEqual([slot([1])]);
  });
});

describe('extractClassRule', () => {
  it('reads the class itself: name, meetings with rooms, usual room, contact and office hours', () => {
    const text = [...SAMPLE_SYLLABUS.slice(0, 4), 'Lectures: MWF 10:30-11:35am in Snell Library 108', 'Lab: Tuesdays 4:35-6:15pm in Dana 200'].join('\n');
    expect(extractClassRule(text, '2027-01-07')).toEqual({
      name: 'PHYS 1151 Physics for Engineering', location: 'Snell Library 108', startDate: null, endDate: null,
      meetings: [
        { weekdays: [1, 3, 5], startTime: '10:30', endTime: '11:35', location: 'Snell Library 108' },
        { weekdays: [2], startTime: '16:35', endTime: '18:15', location: 'Dana 200' },
      ],
      sections: [],
      teacher: 'Dr. Priya Patel', teacherEmail: 'p.patel@northeastern.edu', teacherPhone: '(617) 373-2000',
      officeHours: [{ weekdays: [1, 3], startTime: '14:00', endTime: '15:30', location: 'Dana 210' }],
    });
  });

  it('prefers a stated location line and reads registrar day letters', () => {
    const r = extractClassRule('CS 3500: Object-Oriented Design\nLocation: Richards Hall 300\nClass meets TR 11:45am-1:25pm', '2027-01-07');
    expect(r).toMatchObject({ name: 'CS 3500 Object-Oriented Design', location: 'Richards Hall 300', meetings: [{ weekdays: [2, 4], startTime: '11:45', endTime: '13:25', location: null }] });
  });

  it('leaves the name empty without a course code', () => {
    expect(extractClassRule('Welcome to the course!', '2027-01-07')).toMatchObject({ name: null, meetings: [], location: null });
  });
});

describe('extractClassRule sections', () => {
  const read = (lines: string[]) => extractClassRule(lines.join('\n'), '2027-01-07');
  const meet = (weekdays: number[], startTime: string, endTime: string, location: string | null = null) => ({ weekdays, startTime, endTime, location });

  it('reads a meeting line that opens with a section label as a section', () => {
    const r = read(['MATH 2341 Differential Equations', 'Section 01: MWF 9:15-10:20am in Snell 108', 'Sec. 2 MWF 10:30-11:35am in Snell 108', 'Sec03 TR 1:35-3:15pm']);
    expect(r.meetings).toEqual([]);
    expect(r.sections).toEqual([
      { group: null, label: 'Section 01', meetings: [meet([1, 3, 5], '09:15', '10:20', 'Snell 108')] },
      { group: null, label: 'Sec. 2', meetings: [meet([1, 3, 5], '10:30', '11:35', 'Snell 108')] },
      { group: null, label: 'Sec 03', meetings: [meet([2, 4], '13:35', '15:15')] },
    ]);
  });

  it('reads a label on its own line with the meeting on the next line', () => {
    const r = read(['Section A', 'Tuesdays and Thursdays 11:45am-1:25pm in Richards 300', 'Section B', 'TR 3:25-5:05pm']);
    expect(r.sections).toEqual([
      { group: null, label: 'Section A', meetings: [meet([2, 4], '11:45', '13:25', 'Richards 300')] },
      { group: null, label: 'Section B', meetings: [meet([2, 4], '15:25', '17:05')] },
    ]);
  });

  it('reads CRNs as labels, with or without a colon', () => {
    const r = read(['CRN 34567 TR 1:35-3:15pm', 'CRN: 34568 MWF 8-9:05am']);
    expect(r.sections.map((s) => s.label)).toEqual(['CRN 34567', 'CRN 34568']);
    expect(r.sections[1].meetings).toEqual([meet([1, 3, 5], '08:00', '09:05')]);
  });

  it('groups sections by kind when lectures and recitations are both chosen, and keeps unlabelled lines shared', () => {
    const r = read([
      'PHYS 1151 Lecture (Sec 01) MWF 9:15-10:20am', 'PHYS 1151 Lecture (Sec 02) MWF 10:30-11:35am',
      'Recitation Section R1 Thursdays 2-3pm', 'Recitation Section R2 Fridays 2-3pm', 'Lab: Tuesdays 4:35-6:15pm in Dana 200',
    ]);
    expect(r.meetings).toEqual([meet([2], '16:35', '18:15', 'Dana 200')]);
    expect(r.sections.map((s) => [s.group, s.label])).toEqual([['Lecture', 'Sec 01'], ['Lecture', 'Sec 02'], ['Recitation', 'Section R1'], ['Recitation', 'Section R2']]);
  });

  it('leaves group empty when the sections are all one kind', () => {
    const r = read(['Lecture Section 01 MWF 9:15-10:20am', 'Lecture Section 02 MWF 10:30-11:35am']);
    expect(r.sections.map((s) => s.group)).toEqual([null, null]);
  });

  it('finds one section for a single labelled line (draftClass folds it into the meetings)', () => {
    expect(read(['Section 01: MWF 9:15-10:20am']).sections).toEqual([{ group: null, label: 'Section 01', meetings: [meet([1, 3, 5], '09:15', '10:20')] }]);
  });

  it('does not take prose, exam lines or office hours for sections', () => {
    const r = read([
      'Please see Section 3 of the handbook before the Monday 2-3pm review.', 'Lectures: MWF 9-10am in Snell 108',
      'Section 01 final exam: Monday Dec 14 1-3pm', 'Sec 02 office hours: Tuesdays 2-3pm', 'Section 2', 'Grades are posted weekly.',
    ]);
    expect(r.sections).toEqual([]);
    expect(r.meetings).toContainEqual(meet([1, 3, 5], '09:00', '10:00', 'Snell 108'));
  });
});
