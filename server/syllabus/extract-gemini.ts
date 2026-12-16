import { syllabusExtractionSchema, type SyllabusExtraction } from '../../shared/syllabus.js';
import { geminiJson } from '../gemini.js';

const nullableString = { type: 'STRING', nullable: true };
const schema = {
  type: 'OBJECT',
  properties: {
    teacher: nullableString,
    teacherEmail: nullableString,
    teacherPhone: nullableString,
    officeHours: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          weekdays: { type: 'ARRAY', items: { type: 'INTEGER' }, description: '0=Sunday … 6=Saturday' },
          startTime: { type: 'STRING', description: 'HH:MM 24h' },
          endTime: { type: 'STRING', description: 'HH:MM 24h' },
          location: nullableString,
        },
        required: ['weekdays', 'startTime', 'endTime', 'location'],
      },
    },
    exams: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          date: { type: 'STRING', description: 'YYYY-MM-DD' },
          time: { type: 'STRING', nullable: true, description: 'HH:MM 24h start' },
          durationMinutes: { type: 'INTEGER', nullable: true },
        },
        required: ['title', 'date', 'time', 'durationMinutes'],
      },
    },
  },
  required: ['teacher', 'teacherEmail', 'teacherPhone', 'officeHours', 'exams'],
};

/** Gemini reads the PDF itself. Returns null on any failure so the caller falls back to rules. */
export async function extractGemini(pdf: Uint8Array, className: string, termStart: string, termEnd: string): Promise<SyllabusExtraction | null> {
  const prompt = [
    `This is the syllabus for "${className}", a class running ${termStart} to ${termEnd}.`,
    'Extract: the instructor (name, email, phone), weekly office hours (days, times, location), and every exam with a specific date',
    '(midterms, finals, tests; not homework or quizzes). Use the term dates to fill in missing years. Use null for anything not stated.',
  ].join(' ');
  const raw = await geminiJson(prompt, schema, pdf);
  const parsed = syllabusExtractionSchema.safeParse(raw);
  if (raw && !parsed.success) console.error('[gemini] syllabus output didn’t match the schema; using the rule parser', parsed.error.issues);
  return parsed.success ? parsed.data : null;
}
