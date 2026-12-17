import { z } from 'zod';

const hhmm = z.string().regex(/^\d{2}:\d{2}$/);
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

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

/** A new class read from its syllabus, before the class exists: everything the class form holds. */
export const classDraftSchema = z.object({
  name: z.string().nullable(),
  location: z.string().nullable(),
  startDate: ymd.nullable(),
  endDate: ymd.nullable(),
  meetings: z.array(weekly),
  teacher: z.string().nullable(),
  teacherEmail: z.string().nullable(),
  teacherPhone: z.string().nullable(),
  officeHours: z.array(weekly),
  color: z.string(), // one of shared/colors PRESETS
});
export type ClassDraft = z.infer<typeof classDraftSchema>;
export const classDraftRequestSchema = z.object({ path: z.string().min(3).max(500), semesterId: z.guid() });

export const syllabusRequestSchema =z.object({ classId: z.guid(), path: z.string().min(3).max(500) });

export type SyllabusResult = { exams: number; coursework: number; officeHours: number; contact: boolean; duplicates: number; skipped: number };
