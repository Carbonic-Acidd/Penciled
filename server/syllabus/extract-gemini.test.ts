import { beforeEach, describe, expect, it, vi } from 'vitest';
import { geminiJson } from '../gemini.js';
import { extractClassGemini, extractGemini } from './extract-gemini.js';

vi.mock('../gemini.js', () => ({ geminiJson: vi.fn() }));
const mocked = vi.mocked(geminiJson);
const pdf = new Uint8Array();

const meet = (weekdays: number[], startTime: string, endTime: string, location: string | null = null) => ({ weekdays, startTime, endTime, location });
const read = {
  name: 'MATH 2341 Differential Equations', location: null, startDate: null, endDate: null, meetings: [], sections: [],
  teacher: null, teacherEmail: null, teacherPhone: null, officeHours: [], color: 'Blue',
};

describe('extractClassGemini', () => {
  beforeEach(() => mocked.mockReset());

  it('drops a malformed meeting instead of the whole read, and pads "9:00"', async () => {
    mocked.mockResolvedValueOnce({
      ...read,
      meetings: [meet([2], '16:35', '18:15', 'Dana 200'), meet([], '10:00', '11:00')],
      officeHours: [meet([1], 'TBA', 'TBA'), meet([3], '14:00', '15:30', 'Dana 210')],
      sections: [
        { group: null, label: 'Sec 01', meetings: [meet([1, 3, 5], '9:15', '10:20'), { weekdays: [1], startTime: 'TBA' }, 'nonsense'] },
        { group: null, label: 'Sec 02', meetings: [meet([1, 3, 5], '10:30', '11:35')] },
        { group: null, label: 'Sec 03', meetings: [meet([], 'TBA', 'TBA')] },
      ],
    });
    expect(await extractClassGemini(pdf, '2027-01-11', '2027-04-30', [])).toMatchObject({
      meetings: [meet([2], '16:35', '18:15', 'Dana 200')],
      officeHours: [meet([3], '14:00', '15:30', 'Dana 210')],
      sections: [
        { label: 'Sec 01', meetings: [meet([1, 3, 5], '09:15', '10:20')] },
        { label: 'Sec 02', meetings: [meet([1, 3, 5], '10:30', '11:35')] },
        { label: 'Sec 03', meetings: [] }, // foldSections drops it
      ],
    });
  });

  it('drops a start or end date that does not exist instead of the whole read', async () => {
    mocked.mockResolvedValueOnce({ ...read, startDate: '2027-02-30', endDate: '2027-04-30', meetings: [meet([2], '16:35', '18:15')] });
    expect(await extractClassGemini(pdf, '2027-01-11', '2027-04-30', [])).toMatchObject({ startDate: null, endDate: '2027-04-30', meetings: [meet([2], '16:35', '18:15')] });
  });

  it('still returns null for output that is not a class read', async () => {
    mocked.mockResolvedValueOnce({ ...read, meetings: 'MWF' });
    expect(await extractClassGemini(pdf, '2027-01-11', '2027-04-30', [])).toBeNull();
  });
});

describe('extractGemini', () => {
  beforeEach(() => mocked.mockReset());

  it('drops a malformed office-hours entry instead of the whole read', async () => {
    mocked.mockResolvedValueOnce({
      teacher: 'Dr. Patel', teacherEmail: null, teacherPhone: null, officeHours: [meet([], '14:00', '15:00'), meet([1], '2:00', '3:30')],
      exams: [{ title: 'Midterm 1', date: '2027-02-18', time: '18:00', durationMinutes: 90 }], coursework: [],
    });
    expect(await extractGemini(pdf, 'MATH 2341', '2027-01-11', '2027-04-30')).toMatchObject({ officeHours: [meet([1], '02:00', '03:30')], exams: [{ title: 'Midterm 1' }] });
  });
  it('drops an exam or due date that does not exist and keeps the rest', async () => {
    mocked.mockResolvedValueOnce({
      teacher: null, teacherEmail: null, teacherPhone: null, officeHours: [],
      exams: [{ title: 'Midterm 1', date: '2027-02-30', time: '18:00', durationMinutes: 90 }, { title: 'Midterm 2', date: '2027-03-25', time: null, durationMinutes: null }],
      coursework: [
        { title: 'HW 1', kind: 'assignment', date: '2027-02-05', time: '24:30' },
        { title: 'HW 2', kind: 'assignment', date: '2027-02-12', time: '23:59' },
      ],
    });
    expect(await extractGemini(pdf, 'MATH 2341', '2027-01-11', '2027-04-30')).toMatchObject({
      exams: [{ title: 'Midterm 2', date: '2027-03-25' }],
      coursework: [{ title: 'HW 2', date: '2027-02-12', time: '23:59' }],
    });
  });
});
