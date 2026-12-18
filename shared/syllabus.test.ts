import { describe, expect, it } from 'vitest';
import { syllabusRequestSchema } from './syllabus.js';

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
