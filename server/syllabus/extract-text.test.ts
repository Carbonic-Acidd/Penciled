import { describe, expect, it } from 'vitest';
import { makePdf, SAMPLE_SYLLABUS } from '../../tests/fixtures/make-pdf.js';
import { pdfText } from './extract-text.js';

describe('pdfText', () => {
  it('reads the lines of a PDF', async () => {
    const text = await pdfText(makePdf(SAMPLE_SYLLABUS));
    for (const line of ['Instructor: Dr. Priya Patel', 'Midterm 2: March 25, 6-7:30pm']) expect(text).toContain(line);
  });
});
