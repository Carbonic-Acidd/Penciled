import { z } from 'zod';

export const MAX_SYLLABUS_BYTES = 10 * 1024 * 1024;
export const MAX_PART_BYTES = 3 * 1024 * 1024;
export const MAX_PARTS = Math.ceil(MAX_SYLLABUS_BYTES / MAX_PART_BYTES);
export const filePathSchema = z.string().min(3).max(500);
export const SYLLABUS_TOO_BIG = 'That PDF is over 10 MB. Try a smaller copy of the syllabus.';

const hhmm = z.iso.time({ precision: -1 });
const ymd = z.iso.date();

/** What syllabus reading finds. Dates/times are local wall time. */
export const syllabusExtractionSchema = z.object({
  teacher: z.string().nullable(),
  teacherEmail: z.string().nullable(),
  teacherPhone: z.string().nullable(),
  officeHours: z.array(z.object({ weekdays: z.array(z.number().int().min(0).max(6)).min(1), startTime: hhmm, endTime: hhmm, location: z.string().nullable() })),
  exams: z.array(z.object({ title: z.string().min(1), date: ymd, time: hhmm.nullable(), durationMinutes: z.number().int().positive().nullable() })),
  coursework: z.array(z.object({ title: z.string().min(1), kind: z.enum(['assignment', 'quiz', 'project']), date: ymd, time: hhmm.nullable() })),
});
export type SyllabusExtraction = z.infer<typeof syllabusExtractionSchema>;

const weekly = z.object({ weekdays: z.array(z.number().int().min(0).max(6)).min(1), startTime: hhmm, endTime: hhmm, location: z.string().nullable() });

/**
 * One section of a class taught in several sections, as the syllabus lists it. `group` is the kind of meeting the
 * student picks one of ("Lecture", "Recitation", "Lab"); null when the syllabus has only one kind. `label` is the
 * syllabus's own name for it ("Sec 02", "Section A", "CRN 34567", "TR lecture").
 */
export const classSectionSchema = z.object({
  group: z.string().nullable(),
  label: z.string().min(1),
  meetings: z.array(weekly).min(1),
});
export type ClassSection = z.infer<typeof classSectionSchema>;

/** A new class read from its syllabus, before the class exists: everything the class form holds. */
export const classDraftSchema = z.object({
  name: z.string().nullable(),
  location: z.string().nullable(),
  startDate: ymd.nullable(),
  endDate: ymd.nullable(),
  meetings: z.array(weekly), // meetings every student attends (none that belong to a section in `sections`)
  /**
   * Choices the student makes: in each group (sections with the same `group`, in order of first appearance) they
   * attend exactly one section. Only groups with two or more sections; empty when there is nothing to choose.
   */
  sections: z.array(classSectionSchema),
  /** Which of startDate/endDate the syllabus didn't state, so they were fitted to the semester and meeting weekdays (fitDates). */
  datesFitted: z.object({ start: z.boolean(), end: z.boolean() }),
  teacher: z.string().nullable(),
  teacherEmail: z.string().nullable(),
  teacherPhone: z.string().nullable(),
  officeHours: z.array(weekly),
  color: z.string(), // one of shared/colors PRESETS
});
export type ClassDraft = z.infer<typeof classDraftSchema>;
export const classDraftRequestSchema = z.object({ path: filePathSchema, semesterId: z.guid() });

/**
 * `section`: the sections the student picked on the New class form, as one short line ("Lecture Sec 02, Recitation R05"),
 * so reading keeps only that section's exams and due dates where the syllabus gives them per section. Blank = none.
 */
export const syllabusRequestSchema = z.object({
  classId: z.guid(),
  path: filePathSchema,
  section: z.string().trim().max(200).optional().transform((s) => s || undefined),
});

export type SyllabusResult = { exams: number; coursework: number; officeHours: number; contact: boolean; duplicates: number; skipped: number };
