import { z } from 'zod';
import { COURSEWORK_KINDS } from './coursework.js';
import { isRealDate } from './time.js';

const time = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'Choose a start and end time.');
const title = z.string().trim().min(1, 'Give it a title.');
const CHOOSE_DUE = 'Choose a date and time.';
const dueAt = z.iso.datetime({ offset: true, error: CHOOSE_DUE }).refine((due) => isRealDate(due.slice(0, 10)), CHOOSE_DUE);

/** Editable fields per review kind ("edit before approving"). Unknown keys are dropped. */
export const reviewEditSchemas = {
  coursework_new: z.object({
    title, kind: z.enum(COURSEWORK_KINDS), due_at: dueAt,
    class_id: z.guid(), duration_minutes: z.number().int().positive().nullable(), details: z.string().nullable(), is_completed: z.boolean(),
  }).partial(),
  coursework_change: z.object({
    title, kind: z.enum(COURSEWORK_KINDS), due_at: dueAt,
  }).partial(),
  office_hours: z.object({
    weekdays: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one day.'), start_time: time, end_time: time, location: z.string().nullable(),
  }).partial().refine((p) => !p.start_time || !p.end_time || p.end_time.slice(0, 5) > p.start_time.slice(0, 5), 'The end time has to be after the start time.'),
  teacher_contact: z.object({
    teacher: z.string().nullable(), teacher_email: z.string().nullable(), teacher_phone: z.string().nullable(),
  }).partial(),
} as const;

export type ReviewKind = keyof typeof reviewEditSchemas;

export const reviewRequestSchema = z.object({
  action: z.enum(['approve', 'reject', 'undo']),
  ids: z.array(z.guid()).min(1).max(500),
  edits: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
});

/**
 * Whether approving adds new coursework as done: as the user set it, else once its due time has passed, whether it
 * came from Canvas or a syllabus, and also if it went past due while waiting in the Inbox.
 */
export function doneOnApprove(p: { is_completed?: unknown; due_at?: unknown }, now = new Date()): boolean {
  return typeof p.is_completed === 'boolean' ? p.is_completed : Date.parse(String(p.due_at)) < now.getTime();
}

export type ReviewResult = { approved: number; rejected: number; undone: number; failed: { id: string; error: string }[]; skipped?: string[] };
