import { PRESET_NAMES } from '../../shared/colors.js';
import { z } from 'zod';
import { classDraftSchema, classSectionSchema, syllabusExtractionSchema, type SyllabusExtraction } from '../../shared/syllabus.js';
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

const weeklyEntry = classSectionSchema.shape.meetings.element;
const padHour = (t: unknown) => (typeof t === 'string' && /^\d:\d{2}$/.test(t.trim()) ? `0${t.trim()}` : t);
/** A list of weekly meetings where one bad entry (no weekdays, "TBA" for a time) is dropped instead of failing the whole read. "9:00" reads as "09:00". */
const lenientWeekly = z.array(z.unknown()).transform((items) => items.flatMap((item) => {
  const entry = item && typeof item === 'object' ? { ...item, startTime: padHour((item as { startTime?: unknown }).startTime), endTime: padHour((item as { endTime?: unknown }).endTime) } : item;
  const parsed = weeklyEntry.safeParse(entry);
  return parsed.success ? [parsed.data] : [];
}));
const lenientList = <T extends z.ZodType>(entry: T) => z.array(z.unknown()).transform((items) => items.flatMap((item) => {
  const parsed = entry.safeParse(item);
  return parsed.success ? [parsed.data as z.infer<T>] : [];
}));
const extractionReadSchema = syllabusExtractionSchema.extend({
  officeHours: lenientWeekly,
  exams: lenientList(syllabusExtractionSchema.shape.exams.element),
  coursework: lenientList(syllabusExtractionSchema.shape.coursework.element),
});

/** Gemini reads the PDF itself. Returns null on any failure so the caller falls back to rules. */
export async function extractGemini(pdf: Uint8Array, className: string, termStart: string, termEnd: string, section?: string): Promise<SyllabusExtraction | null> {
  const prompt = [
    `This is the syllabus for "${className}", a class running ${termStart} to ${termEnd}.`,
    ...(section ? [
      `The student is in ${section}. Where exam or due dates or times differ by section, keep only that section's;`,
      'skip items that belong only to other sections.',
    ] : []),
    'Extract: the instructor (name, email, phone); weekly office hours (days, times, location), one entry per time slot with all its weekdays together;',
    'every exam with a specific date (midterms, finals, tests); and every other graded item with a specific due date as coursework:',
    'homework, assignments, problem sets, papers, essays and lab reports as "assignment", quizzes as "quiz", projects, presentations and proposals as "project".',
    'Skip items without a specific date and grading-weight lines. Use the term dates to fill in missing years. Use null for anything not stated.',
  ].join(' ');
  const raw = await geminiJson(prompt, schema, { data: pdf, mimeType: 'application/pdf' });
  const parsed = extractionReadSchema.safeParse(raw);
  if (raw && !parsed.success) console.error('[gemini] syllabus output didn’t match the schema; using the rule parser', parsed.error.issues);
  return parsed.success ? parsed.data : null;
}

const classSchema = {
  type: 'OBJECT',
  properties: {
    name: { type: 'STRING', nullable: true, description: 'Course code then title, e.g. "CS 3500 Object-Oriented Design"' },
    location: { type: 'STRING', nullable: true, description: 'Building and room where every student meets; null if it differs by section' },
    startDate: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD first class meeting' },
    endDate: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD last class meeting' },
    meetings: { ...weekly, description: 'Meetings every student attends; none that belong to one section' },
    sections: {
      type: 'ARRAY',
      description: 'The sections a student chooses between (one per kind); empty when the class has only one section',
      items: {
        type: 'OBJECT',
        properties: {
          group: { type: 'STRING', nullable: true, description: '"Lecture", "Recitation", "Lab"… when students pick one section of each kind; else null' },
          label: { type: 'STRING', description: 'The syllabus\'s own name for the section, e.g. "Sec 02", "Section A", "CRN 34567"' },
          meetings: weekly,
        },
        required: ['group', 'label', 'meetings'],
      },
    },
    teacher: nullableString,
    teacherEmail: nullableString,
    teacherPhone: nullableString,
    officeHours: weekly,
    color: { type: 'STRING', enum: PRESET_NAMES },
  },
  required: ['name', 'location', 'startDate', 'endDate', 'meetings', 'sections', 'teacher', 'teacherEmail', 'teacherPhone', 'officeHours', 'color'],
};

/**
 * What the class read gives the server: the class form without `datesFitted` (the server fits the dates). A section
 * may come back without a label or meetings, and any meeting may be malformed; bad meetings are dropped here and
 * foldSections names or drops such sections, rather than losing the whole read.
 */
const classReadSchema = classDraftSchema.omit({ datesFitted: true }).extend({
  startDate: classDraftSchema.shape.startDate.catch(null),
  endDate: classDraftSchema.shape.endDate.catch(null),
  meetings: lenientWeekly,
  officeHours: lenientWeekly,
  sections: z.array(classSectionSchema.extend({ label: z.string(), meetings: lenientWeekly })),
});
type ClassRead = z.infer<typeof classReadSchema>;

/** Gemini reads a new class's syllabus into the class form; `color` comes back as a PRESET_NAMES name. Null on any failure. */
export async function extractClassGemini(pdf: Uint8Array, termStart: string, termEnd: string, usedColors: string[]): Promise<ClassRead | null> {
  const prompt = [
    `This is a class syllabus for a term running ${termStart} to ${termEnd}.`,
    'Extract the class itself: its name (course code then title), the room where every student meets (null if it differs by section),',
    'its weekly meetings (lectures, labs, recitations: one entry per time slot with all its weekdays together, each with its room if stated),',
    'the first and last class dates if stated, the instructor (name, email, phone) and weekly office hours.',
    'Many syllabi list every section the professor teaches (Sec 01, Sec 02, CRNs, or lecture times the student chooses between).',
    'Then put each section in "sections" with its own meetings and rooms, labelled as the syllabus labels it;',
    'set "group" to the kind ("Lecture", "Recitation", "Lab") when the syllabus has separate kinds and students choose one of each, else null.',
    '"meetings" then holds only meetings every student attends, never a section\'s. With only one section, leave "sections" empty and put its times in "meetings".',
    `Pick the color that best suits the subject${usedColors.length ? `, not one of these (other classes use them): ${usedColors.join(', ')}` : ''}.`,
    'Use null for anything not stated.',
  ].join(' ');
  const raw = await geminiJson(prompt, classSchema, { data: pdf, mimeType: 'application/pdf' });
  const parsed = classReadSchema.safeParse(raw);
  if (raw && !parsed.success) console.error('[gemini] class output didn’t match the schema; using the rule parser', parsed.error.issues);
  return parsed.success ? parsed.data : null;
}
