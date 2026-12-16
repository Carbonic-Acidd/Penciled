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
    coursework: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          kind: { type: 'STRING', enum: ['assignment', 'quiz', 'project'] },
          date: { type: 'STRING', description: 'YYYY-MM-DD due date' },
          time: { type: 'STRING', nullable: true, description: 'HH:MM 24h due time' },
        },
        required: ['title', 'kind', 'date', 'time'],
      },
    },
  },
  required: ['teacher', 'teacherEmail', 'teacherPhone', 'officeHours', 'exams', 'coursework'],
};

/** Gemini reads the PDF itself. Returns null on any failure so the caller falls back to rules. */
export async function extractGemini(pdf: Uint8Array, className: string, termStart: string, termEnd: string): Promise<SyllabusExtraction | null> {
  const prompt = [
    `This is the syllabus for "${className}", a class running ${termStart} to ${termEnd}.`,
    'Extract: the instructor (name, email, phone); weekly office hours (days, times, location), one entry per time slot with all its weekdays together;',
    'every exam with a specific date (midterms, finals, tests); and every other graded item with a specific due date as coursework:',
    'homework, assignments, problem sets, papers, essays and lab reports as "assignment", quizzes as "quiz", projects, presentations and proposals as "project".',
    'Skip items without a specific date and grading-weight lines. Use the term dates to fill in missing years. Use null for anything not stated.',
  ].join(' ');
  const raw = await geminiJson(prompt, schema, pdf);
  const parsed = syllabusExtractionSchema.safeParse(raw);
  if (raw && !parsed.success) console.error('[gemini] syllabus output didn’t match the schema; using the rule parser', parsed.error.issues);
  return parsed.success ? parsed.data : null;
}
