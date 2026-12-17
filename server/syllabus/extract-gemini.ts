import { PRESET_NAMES } from '../../shared/colors.js';
import { classDraftSchema, syllabusExtractionSchema, type ClassDraft, type SyllabusExtraction } from '../../shared/syllabus.js';
import { geminiJson } from '../gemini.js';

const nullableString = { type: 'STRING', nullable: true };
const weekly = {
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
};
const schema = {
  type: 'OBJECT',
  properties: {
    teacher: nullableString,
    teacherEmail: nullableString,
    teacherPhone: nullableString,
    officeHours: weekly,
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

const classSchema = {
  type: 'OBJECT',
  properties: {
    name: { type: 'STRING', nullable: true, description: 'Course code then title, e.g. "CS 3500 Object-Oriented Design"' },
    location: { type: 'STRING', nullable: true, description: 'Building and room where the class usually meets' },
    startDate: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD first class meeting' },
    endDate: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD last class meeting' },
    meetings: weekly,
    teacher: nullableString,
    teacherEmail: nullableString,
    teacherPhone: nullableString,
    officeHours: weekly,
    color: { type: 'STRING', enum: PRESET_NAMES },
  },
  required: ['name', 'location', 'startDate', 'endDate', 'meetings', 'teacher', 'teacherEmail', 'teacherPhone', 'officeHours', 'color'],
};

/** Gemini reads a new class's syllabus into the class form; `color` comes back as a PRESET_NAMES name. Null on any failure. */
export async function extractClassGemini(pdf: Uint8Array, termStart: string, termEnd: string, usedColors: string[]): Promise<ClassDraft | null> {
  const prompt = [
    `This is a class syllabus for a term running ${termStart} to ${termEnd}.`,
    'Extract the class itself: its name (course code then title), the room where it usually meets,',
    'its weekly meetings (lectures, labs, recitations: one entry per time slot with all its weekdays together, each with its room if stated),',
    'the first and last class dates if stated, the instructor (name, email, phone) and weekly office hours.',
    `Pick the color that best suits the subject${usedColors.length ? `, not one of these (other classes use them): ${usedColors.join(', ')}` : ''}.`,
    'Use null for anything not stated.',
  ].join(' ');
  const raw = await geminiJson(prompt, classSchema, pdf);
  const parsed = classDraftSchema.safeParse(raw);
  if (raw && !parsed.success) console.error('[gemini] class output didn’t match the schema; using the rule parser', parsed.error.issues);
  return parsed.success ? parsed.data : null;
}
