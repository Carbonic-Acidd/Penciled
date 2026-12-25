import { describe, expect, it } from 'vitest';
import { syllabusExtractionSchema, syllabusRequestSchema } from './syllabus.js';

describe('syllabusRequestSchema', () => {
  const base = { classId: 'd0000000-0000-0000-0000-0000000000c1', path: 'user/class/syllabus.pdf' };

  it('treats a missing or blank section as none and trims the rest', () => {
    expect(syllabusRequestSchema.parse(base).section).toBeUndefined();
    expect(syllabusRequestSchema.parse({ ...base, section: '' }).section).toBeUndefined();
    expect(syllabusRequestSchema.parse({ ...base, section: '   ' }).section).toBeUndefined();
    expect(syllabusRequestSchema.parse({ ...base, section: '  Sec 02 ' }).section).toBe('Sec 02');
  });

  it('caps the section at 200 characters after trimming, and refuses non-strings', () => {
    expect(syllabusRequestSchema.safeParse({ ...base, section: ` ${'x'.repeat(200)} ` }).success).toBe(true);
    expect(syllabusRequestSchema.safeParse({ ...base, section: 'x'.repeat(201) }).success).toBe(false);
    expect(syllabusRequestSchema.safeParse({ ...base, section: 2 }).success).toBe(false);
  });
});

describe('syllabusExtractionSchema', () => {
  const read = (date: string, time: string | null) => syllabusExtractionSchema.safeParse({
    teacher: null, teacherEmail: null, teacherPhone: null, officeHours: [], exams: [],
    coursework: [{ title: 'HW 1', kind: 'assignment', date, time }],
  }).success;

  it('refuses dates and times that do not exist instead of rolling them into another day', () => {
    expect(read('2026-02-30', null)).toBe(false);
    expect(read('2027-02-29', null)).toBe(false);
    expect(read('2026-02-28', '24:30')).toBe(false);
    expect(read('2026-02-28', '12:60')).toBe(false);
  });

  it('accepts real dates and times, leap days included', () => {
    expect(read('2026-02-28', '23:59')).toBe(true);
    expect(read('2028-02-29', '00:00')).toBe(true);
    expect(read('2026-02-28', null)).toBe(true);
  });
});
