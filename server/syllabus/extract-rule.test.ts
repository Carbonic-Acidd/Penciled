import { describe, expect, it } from 'vitest';
import { SAMPLE_SYLLABUS } from '../../tests/fixtures/make-pdf.js';
import { completeDraft } from './class-draft.js';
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

  it('finds dates in lines whose only colon is in a clock time', () => {
    const { exams, coursework } = extractRule([
      'Midterm exam October 8, 7:00-9:00 PM', 'Final Exam, December 14, 1:00-3:00 PM', 'Exam 1 - Sept 24 at 6:30pm', 'Exam 2: Nov 5, 6:30pm', 'Exam 3:12/10',
      'Homework 3 due October 5 at 11:59pm', 'Quiz 2 on October 20 at 5:00 PM',
    ].join('\n'), '2027-09-08');
    expect(exams).toEqual([
      { title: 'Midterm exam', date: '2027-10-08', time: '19:00', durationMinutes: 120 },
      { title: 'Final Exam', date: '2027-12-14', time: '13:00', durationMinutes: 120 },
      { title: 'Exam 1', date: '2027-09-24', time: '18:30', durationMinutes: null },
      { title: 'Exam 2', date: '2027-11-05', time: '18:30', durationMinutes: null },
      { title: 'Exam 3', date: '2027-12-10', time: null, durationMinutes: null },
    ]);
    expect(coursework).toEqual([
      { title: 'Homework 3', kind: 'assignment', date: '2027-10-05', time: '23:59' },
      { title: 'Quiz 2', kind: 'quiz', date: '2027-10-20', time: '17:00' },
    ]);
  });

  it('keeps an exam number out of the date beside it', () => {
    const { exams } = extractRule([
      'Exam 1 Sept. 24 at 6:30pm', 'Midterm 2 November 12 7:00 PM', 'Exam 3 October 8 7:00-9:00 PM', 'Exam 4 Sept 28', 'Exam 12/2 6:30pm', 'Exam 12 October 7:00 PM',
    ].join('\n'), '2027-09-08');
    expect(exams).toEqual([
      { title: 'Exam 1', date: '2027-09-24', time: '18:30', durationMinutes: null },
      { title: 'Midterm 2', date: '2027-11-12', time: '19:00', durationMinutes: null },
      { title: 'Exam 3', date: '2027-10-08', time: '19:00', durationMinutes: 120 },
      { title: 'Exam 4', date: '2027-09-28', time: null, durationMinutes: null },
      { title: 'Exam', date: '2027-12-02', time: '18:30', durationMinutes: null },
      { title: 'Exam', date: '2027-10-12', time: '19:00', durationMinutes: null },
    ]);
  });

  it('finds a date written before the label', () => {
    const { exams, coursework } = extractRule([
      '10/8 6:30pm Midterm 1: Chapters 1-5', 'Dec 14 1:00-3:00 PM Final Exam: Cumulative, all chapters', 'Nov 12, 7:00 PM, Exam #2, Location: Snell 108',
      'Oct 5 11:59pm Homework 3: Read chapter 2', 'Oct 12 Homework 4: Read chapter 3', 'No class Oct 9 (exam 7:00 PM)',
    ].join('\n'), '2027-09-08');
    expect(exams).toEqual([
      { title: 'Midterm 1', date: '2027-10-08', time: '18:30', durationMinutes: null },
      { title: 'Final Exam', date: '2027-12-14', time: '13:00', durationMinutes: 120 },
      { title: 'Exam #2', date: '2027-11-12', time: '19:00', durationMinutes: null },
      { title: 'Exam', date: '2027-10-09', time: null, durationMinutes: null },
    ]);
    expect(coursework).toEqual([
      { title: 'Homework 3', kind: 'assignment', date: '2027-10-05', time: '23:59' },
      { title: 'Homework 4', kind: 'assignment', date: '2027-10-12', time: null },
    ]);
  });

  it('returns empty results for text with nothing in it', () => {
    expect(extractRule('Welcome to the course!', '2027-01-07')).toEqual({ teacher: null, teacherEmail: null, teacherPhone: null, officeHours: [], exams: [], coursework: [] });
  });

  describe('with a picked section', () => {
    const text = [
      'Section 01: MWF 9:15-10:20am', 'Section 02: MWF 10:30-11:35am', 'Section 03: TR 1:35-3:15pm',
      'Sec 01 Final Exam: Dec 14 1-3pm', 'Sec 02 Final Exam: Dec 15 1-3pm', 'Sec 03 Final Exam: Dec 16 1-3pm',
      'Midterm Exam (Section 01): March 3', 'Midterm Exam (Section 02): March 4', 'Midterm 2: April 1 (all sections)',
      'Quiz 3 (Section 01): Feb 9', 'Homework 2: read Section 4.1 of the text, due Feb 5', 'Project proposal: due April 9',
    ].join('\n');
    const titles = (section?: string) => {
      const r = extractRule(text, '2027-01-07', section);
      return [...r.exams, ...r.coursework].map((i) => i.title);
    };

    it('skips exam and due-date lines naming only other sections, in any label spelling', () => {
      const mine = ['Sec 02 Final Exam', 'Midterm Exam (Section 02)', 'Midterm 2', 'Homework 2', 'Project proposal'];
      expect(titles('Sec 02')).toEqual(mine);
      expect(titles('Section 2')).toEqual(mine);
      expect(titles('Lecture Section 02, Recitation R05')).toEqual(mine);
    });

    it('keeps every line without a pick, or when the pick has no label it knows', () => {
      expect(titles()).toHaveLength(9);
      expect(titles('TR lecture')).toHaveLength(9);
    });

    it('filters only by this syllabus\'s own sections, so textbook section numbers keep their items (fix)', () => {
      const lines = ['Homework 3: Section 7 exercises, due Sep 25', 'Exam 2 covers Section 3 and is on Nov 5', 'Quiz 4 (Section 01): Oct 2'];
      const read = (extra: string[]) => {
        const r = extractRule([...extra, ...lines].join('\n'), '2026-09-02', 'Section 02');
        return [...r.exams, ...r.coursework].map((i) => i.title);
      };
      expect(read(['Section 01: MWF 9:15-10:20am', 'Section 02: MWF 10:30-11:35am'])).toEqual(['Exam 2', 'Homework 3']);
      // No sections found in the text (say Gemini found them in a table): nothing is skipped, extras are rejected in review.
      expect(read([])).toEqual(['Exam 2', 'Homework 3', 'Quiz 4 (Section 01)']);
    });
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

  it('reads a labelled meeting line that mentions exams or quizzes but has no date (fix: these used to be dropped)', () => {
    const sections = (lines: string[]) => read(lines).sections;
    expect(read(['Section 01: TR 1:35-3:15pm in Snell 108 (exams in class)']).sections).toEqual([{ group: null, label: 'Section 01', meetings: [meet([2, 4], '13:35', '15:15', 'Snell 108')] }]);
    expect(sections(['Section 01 meets TR 9:15-10:20am in Snell 108; quizzes in class'])).toEqual([{ group: null, label: 'Section 01', meetings: [meet([2, 4], '09:15', '10:20', 'Snell 108')] }]);
    expect(sections(['Section 01: MWF 9:15-10:20am in Richards 300 (final exam also here)', 'Section 02: MWF 10:30-11:35am in Richards 300']).map((s) => s.label)).toEqual(['Section 01', 'Section 02']);
  });

  it('never takes a dated exam line for a meeting, shared or not', () => {
    const r = read(['Lectures: MWF 9-10am in Snell 108', 'Midterm 1: Thursday, February 18, 7-9pm (all sections)', 'Section 01 midterm: Tuesday 2/16 7-9pm', 'Final exam Monday 18 April 1-3pm, all sections']);
    expect(r).toMatchObject({ meetings: [meet([1, 3, 5], '09:00', '10:00', 'Snell 108')], sections: [] });
  });

  it('keeps a weekly meeting line with an exam or due aside, but never a dated exam (fix: these were dropped)', () => {
    const r = read([
      'Lectures: MWF 10:30-11:35am in Snell 108, Jan 8 - Apr 20 (final exam TBA)', 'Recitation: Fridays 2:50-3:55pm in Hayden 221; quizzes start Jan 17',
      'Midterm 1: Thursday, February 18, 7-9pm (all sections)', 'Section 01: Midterm Oct 14 7-9pm', 'Exams: MW 7-9pm, Feb 3 and Mar 5',
    ]);
    expect(r).toMatchObject({ meetings: [meet([1, 3, 5], '10:30', '11:35', 'Snell 108'), meet([5], '14:50', '15:55', 'Hayden 221')], sections: [] });
    expect(read(['Section 01: MWF 9:15-10:20am; midterm Oct 14 7-9pm', 'Section 02: Midterm Oct 14 7-9pm']).sections).toEqual([
      { group: null, label: 'Section 01', meetings: [meet([1, 3, 5], '09:15', '10:20')] },
    ]);
  });

  it('takes a label alone above a line only when that line is a meeting', () => {
    expect(read(['Section 5', 'Project presentations Monday 1-3pm in Richards 300'])).toMatchObject({ meetings: [], sections: [] });
    expect(read(['Section 5', 'Review lecture on Monday, Feb 8 1-3pm']).sections).toEqual([]); // a dated one-off
    expect(read(['Section 5', 'Lecture Mondays 1-3pm in Richards 300']).sections).toEqual([{ group: null, label: 'Section 5', meetings: [meet([1], '13:00', '15:00', 'Richards 300')] }]);
  });

  it('does not take a reference ("Section 3 of …") for a section', () => {
    expect(read(['Section 3 of the course policies: class Monday 6-7pm review sessions are optional.']).sections).toEqual([]);
    expect(read(['Please see Section 3 of the handbook before the Monday 2-3pm review.']).meetings).toEqual([]);
  });

  it('groups sections naming no kind as lectures when others are recitations', () => {
    const r = read(['Section 01: MWF 9:15-10:20am', 'Section 02: MWF 10:30-11:35am', 'Recitation Section R1: Thursday 2-3pm', 'Recitation Section R2: Friday 2-3pm']);
    expect(r.sections.map((s) => [s.group, s.label])).toEqual([['Lecture', 'Section 01'], ['Lecture', 'Section 02'], ['Recitation', 'Section R1'], ['Recitation', 'Section R2']]);
    const r2 = read(['Lecture Sec 01: MWF 9:15-10:20am', 'Sec 02: MWF 10:30-11:35am', 'Recitation Sec R01: Thursday 2-3pm', 'Recitation Sec R02: Friday 2-3pm']);
    expect(r2.sections.map((s) => [s.group, s.label])).toEqual([['Lecture', 'Sec 01'], ['Lecture', 'Sec 02'], ['Recitation', 'Sec R01'], ['Recitation', 'Sec R02']]);
    expect(read(['Sec 01: MWF 9:15-10:20am', 'Lecture Sec 02: MWF 10:30-11:35am']).sections.map((s) => s.group)).toEqual([null, null]);
  });

  it('merges lines for the same section however its label is spelled, keeping the first spelling', () => {
    const r = read(['Section 01: MWF 9:15-10:20am', 'Section 02: MWF 10:30-11:35am', 'Sec 01 Lab: Tue 2-4pm', 'Sec 2 Lab: Thu 2-4pm', 'section 1: MWF 9:15-10:20am']);
    expect(r.sections).toEqual([
      { group: null, label: 'Section 01', meetings: [meet([1, 3, 5], '09:15', '10:20'), meet([2], '14:00', '16:00')] },
      { group: null, label: 'Section 02', meetings: [meet([1, 3, 5], '10:30', '11:35'), meet([4], '14:00', '16:00')] },
    ]);
    // Named kinds that differ stay apart: lab sections numbered like the lectures are a choice of their own.
    const r2 = read(['Lecture Section 01: MWF 9:15-10:20am', 'Lecture Section 02: MWF 10:30-11:35am', 'Lab Section 01: Tue 2-4pm', 'Lab Section 02: Thu 2-4pm']);
    expect(r2.sections.map((s) => [s.group, s.label])).toEqual([['Lecture', 'Section 01'], ['Lecture', 'Section 02'], ['Lab', 'Section 01'], ['Lab', 'Section 02']]);
  });

  it('keeps recitations numbered like the lectures as a choice of their own (fix: they merged into the lectures)', () => {
    const r = read([
      'Section 01: MWF 9:15-10:20am in Richards 300', 'Section 02: MWF 10:30-11:35am in Snell 108',
      'Recitation Section 01: Thursday 9:50-10:55am in Hayden 221', 'Recitation Section 02: Thursday 11:00am-12:05pm in Hayden 221',
      'Recitation Section 03: Friday 9:50-10:55am in Hayden 221', 'Recitation Section 04: Friday 11:00am-12:05pm in Hayden 221',
    ]);
    expect(r.sections.map((s) => [s.group, s.label, s.meetings.length])).toEqual([
      ['Lecture', 'Section 01', 1], ['Lecture', 'Section 02', 1],
      ['Recitation', 'Section 01', 1], ['Recitation', 'Section 02', 1], ['Recitation', 'Section 03', 1], ['Recitation', 'Section 04', 1],
    ]);
    expect(r.sections[0].meetings).toEqual([meet([1, 3, 5], '09:15', '10:20', 'Richards 300')]);
    expect(r.sections[2].meetings).toEqual([meet([4], '09:50', '10:55', 'Hayden 221')]);
  });

  it('keeps the section number out of the time', () => {
    expect(read(['Section 01 - 9:15am-10:20am MWF', 'Section 02 - 11:45am-1:25pm TR', 'CRN 34567 - 8-9:05am MWF']).sections.map((s) => s.meetings)).toEqual([
      [meet([1, 3, 5], '09:15', '10:20')], [meet([2, 4], '11:45', '13:25')], [meet([1, 3, 5], '08:00', '09:05')],
    ]);
  });

  it('keeps the room of a single-section syllabus once folded', () => {
    const d = completeDraft({ ...read(['MATH 2341 Differential Equations', 'Section 01: MWF 9:15-10:20am in Snell Engineering 168']), color: '' }, '2027-01-11', '2027-04-30', []);
    expect(d).toMatchObject({ location: 'Snell Engineering 168', meetings: [meet([1, 3, 5], '09:15', '10:20', 'Snell Engineering 168')], sections: [] });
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
