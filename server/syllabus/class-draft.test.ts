import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../shared/colors.js';
import { fitDates } from '../../shared/time.js';
import { completeDraft, foldSections, pickColor } from './class-draft.js';

const [BLUE, GREEN, PINK, ORANGE, PURPLE, TEAL] = PRESETS;

describe('pickColor', () => {
  it('picks a color for the subject', () => {
    expect(pickColor('PHYS 1151 Physics for Engineering', [])).toBe(ORANGE);
    expect(pickColor('BIOL 1111 General Biology', [])).toBe(GREEN);
    expect(pickColor('ENGW 1111 First-Year Writing', [])).toBe(PURPLE);
    expect(pickColor('CS 3500 Object-Oriented Design', [])).toBe(BLUE);
  });

  it('skips colors other classes in the semester use (any letter case)', () => {
    expect(pickColor('MATH 2331 Linear Algebra', [BLUE.toUpperCase()])).toBe(TEAL);
    expect(pickColor('Underwater Basket Weaving', [BLUE, GREEN])).toBe(PINK);
  });

  it('takes an unused suggestion by name or hex, and ignores a used one', () => {
    expect(pickColor('MATH 2331 Linear Algebra', [], 'Pink')).toBe(PINK);
    expect(pickColor('MATH 2331 Linear Algebra', [], TEAL)).toBe(TEAL);
    expect(pickColor('MATH 2331 Linear Algebra', [PINK], 'Pink')).toBe(BLUE);
  });

  it('still returns the best fit when every preset is taken', () => {
    expect(pickColor('PHYS 1151', PRESETS)).toBe(ORANGE);
  });
});

describe('fitDates', () => {
  // 2027-01-11 is a Monday; 2027-04-30 is a Friday.
  it('moves to the first and last meeting weekday inside the semester', () => {
    expect(fitDates('2027-01-11', '2027-04-30', [2, 4])).toEqual({ startDate: '2027-01-12', endDate: '2027-04-29' });
    expect(fitDates('2027-01-11', '2027-04-30', [1, 3, 5])).toEqual({ startDate: '2027-01-11', endDate: '2027-04-30' });
  });

  it('keeps the semester dates without meetings or when no meeting day fits', () => {
    expect(fitDates('2027-01-11', '2027-04-30', [])).toEqual({ startDate: '2027-01-11', endDate: '2027-04-30' });
    expect(fitDates('2027-01-11', '2027-01-12', [5])).toEqual({ startDate: '2027-01-11', endDate: '2027-01-12' });
  });
});

const meet = (weekdays: number[], startTime: string, endTime: string, location: string | null = null) => ({ weekdays, startTime, endTime, location });
const MWF9 = meet([1, 3, 5], '09:15', '10:20', 'Snell 108');
const MWF10 = meet([1, 3, 5], '10:30', '11:35', 'Snell 108');
const TR1 = meet([2, 4], '13:35', '15:15');
const LAB = meet([2], '16:35', '18:15', 'Dana 200');

describe('foldSections', () => {
  it('keeps groups with a real choice, groups in order of first appearance', () => {
    const sections = [
      { group: 'Lecture', label: 'Sec 01', meetings: [MWF9] }, { group: 'Recitation', label: 'R1', meetings: [meet([4], '14:00', '15:00')] },
      { group: 'Lecture', label: 'Sec 02', meetings: [MWF10] }, { group: 'Recitation', label: 'R2', meetings: [meet([5], '14:00', '15:00')] },
    ];
    expect(foldSections([LAB], sections)).toEqual({ meetings: [LAB], sections: [sections[0], sections[2], sections[1], sections[3]] });
  });

  it('folds a group with only one section into the meetings', () => {
    expect(foldSections([], [{ group: null, label: 'Section 01', meetings: [MWF9] }])).toEqual({ meetings: [MWF9], sections: [] });
    expect(foldSections([], [{ group: 'Lab', label: 'L1', meetings: [LAB] }, { group: null, label: 'Sec 1', meetings: [MWF9] }, { group: null, label: 'Sec 2', meetings: [MWF10] }])).toEqual({
      meetings: [LAB], sections: [{ group: null, label: 'Sec 1', meetings: [MWF9] }, { group: null, label: 'Sec 2', meetings: [MWF10] }],
    });
  });

  it('drops duplicate sections, and folds a group whose sections are all identical', () => {
    const r = foldSections([], [{ group: null, label: 'Sec 1', meetings: [MWF9] }, { group: null, label: 'Sec 2', meetings: [TR1] }, { group: null, label: 'Sec 1 again', meetings: [{ ...MWF9, weekdays: [5, 3, 1] }] }]);
    expect(r.sections.map((s) => s.label)).toEqual(['Sec 1', 'Sec 2']);
    expect(foldSections([], [{ group: null, label: 'Sec 1', meetings: [MWF9] }, { group: null, label: 'Sec 2', meetings: [MWF9] }])).toEqual({ meetings: [MWF9], sections: [] });
  });

  it('removes shared meetings repeated inside a section (room or not) and repeated shared meetings', () => {
    const sections = [{ group: null, label: 'Sec 1', meetings: [MWF9] }, { group: null, label: 'Sec 2', meetings: [MWF10] }];
    expect(foldSections([{ ...MWF9, location: null }, MWF10, LAB, LAB], sections)).toEqual({ meetings: [LAB], sections });
  });

  it('compares group names ignoring case and spaces, showing the first spelling', () => {
    const r = foldSections([], [{ group: 'Lecture', label: 'Sec 1', meetings: [MWF9] }, { group: ' lecture ', label: 'Sec 2', meetings: [MWF10] }]);
    expect(r).toEqual({ meetings: [], sections: [{ group: 'Lecture', label: 'Sec 1', meetings: [MWF9] }, { group: 'Lecture', label: 'Sec 2', meetings: [MWF10] }] });
  });

  it('drops sections without meetings and names unlabelled ones', () => {
    expect(foldSections([], [{ group: '', label: 'Sec 1', meetings: [] }, { group: ' ', label: ' ', meetings: [MWF9] }, { group: null, label: 'Sec 2', meetings: [TR1] }]).sections).toEqual([
      { group: null, label: 'Section 1', meetings: [MWF9] }, { group: null, label: 'Sec 2', meetings: [TR1] },
    ]);
  });
});

describe('completeDraft', () => {
  const base = {
    name: 'MATH 2341 Differential Equations', location: null, startDate: null, endDate: null, meetings: [], sections: [],
    teacher: null, teacherEmail: null, teacherPhone: null, officeHours: [], color: '',
  };

  it('fits unstated dates over every section’s weekdays and says so', () => {
    // 2027-01-11 is a Monday, 2027-04-30 a Friday. Sections meet TR and Fri only: first Tue, last Fri.
    const d = completeDraft({ ...base, sections: [{ group: null, label: 'Sec 1', meetings: [TR1] }, { group: null, label: 'Sec 2', meetings: [meet([5], '09:00', '10:00')] }] }, '2027-01-11', '2027-04-30', []);
    expect(d).toMatchObject({ startDate: '2027-01-12', endDate: '2027-04-30', datesFitted: { start: true, end: true }, color: BLUE });
    expect(d.sections).toHaveLength(2);
  });

  it('takes the room from the meetings left after folding when none is stated, a lone section’s included', () => {
    expect(completeDraft({ ...base, sections: [{ group: null, label: 'Sec 1', meetings: [MWF9] }] }, '2027-01-11', '2027-04-30', []).location).toBe('Snell 108');
    expect(completeDraft({ ...base, location: 'Richards 300', meetings: [MWF9] }, '2027-01-11', '2027-04-30', []).location).toBe('Richards 300');
    const twoSections = completeDraft({ ...base, sections: [{ group: null, label: 'Sec 1', meetings: [MWF9] }, { group: null, label: 'Sec 2', meetings: [MWF10] }] }, '2027-01-11', '2027-04-30', []);
    expect(twoSections.location).toBeNull();
  });

  it('keeps stated dates and folds lone sections before fitting', () => {
    const d = completeDraft({ ...base, startDate: '2027-01-14', sections: [{ group: null, label: 'Sec 1', meetings: [TR1] }] }, '2027-01-11', '2027-04-30', []);
    expect(d).toMatchObject({ startDate: '2027-01-14', endDate: '2027-04-29', datesFitted: { start: false, end: true }, meetings: [TR1], sections: [] });
  });
});
