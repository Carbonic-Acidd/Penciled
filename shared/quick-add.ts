import { z } from 'zod';

export const QUICK_ADD_KINDS = ['event', 'assignment', 'quiz', 'exam', 'project'] as const;

/** What a parser extracts from one sentence. Date/time are local to the user's timezone. */
export const quickAddParseSchema = z.object({
  title: z.string().min(1),
  kind: z.enum(QUICK_ADD_KINDS),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  time: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  durationMinutes: z.number().int().positive().nullable(),
  location: z.string().min(1).nullable(),
  /** Only Gemini sets this, choosing from the user's saved colors and past event colors. */
  color: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional(),
});
export type QuickAddParse = z.infer<typeof quickAddParseSchema>;

/** `preview: true` returns the plan without writing (rule parser only, so typing never spends Gemini quota). */
export const quickAddRequestSchema = z.object({ text: z.string().trim().min(1).max(500), preview: z.boolean().optional() });

/** Exactly what a quick add would write. Date/time are local to the user's timezone; startsAt is UTC. */
export type QuickAddPlan = {
  type: 'event' | 'coursework';
  title: string;
  kind: QuickAddParse['kind'];
  date: string;
  time: string;
  startsAt: string;
  /** Events and exams only. */
  durationMinutes: number | null;
  location: string | null;
  color: string | null;
  class: { id: string; name: string } | null;
  /** Fields filled from past events rather than the sentence. */
  filled: string[];
  summary: string;
};

export type QuickAddResult = {
  type: 'event' | 'coursework';
  id: string;
  title: string;
  date: string;
  summary: string;
  /** Fields filled from past events rather than the sentence. */
  filled: string[];
  /** Calendar URL that opens the new item (used by notifications). */
  url: string;
};

/** Only these leading words are stripped. Never "generate": it's a club name. */
export function stripTrigger(text: string): string {
  return text.trim().replace(/^(add|create|schedule)\b[\s:,-]*/i, '').trim();
}
