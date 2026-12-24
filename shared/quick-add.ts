import { z } from 'zod';

export const QUICK_ADD_KINDS = ['event', 'assignment', 'quiz', 'exam', 'project'] as const;
/** add: create an item. done: mark an existing item done ("diff eq class was canceled Monday"). unclear: gibberish or an accidental press; nothing is written. */
export const QUICK_ADD_INTENTS = ['add', 'done', 'unclear'] as const;

/**
 * What a parser extracts from one sentence. Date/time are local to the user's timezone.
 * For intent "done", title/kind/date describe the item to mark done (kind "event" covers class meetings and events).
 */
export const quickAddParseSchema = z.object({
  intent: z.enum(QUICK_ADD_INTENTS),
  /** Only Gemini sets this: the id of the user's class the sentence refers to, chosen from the list it was given. */
  classId: z.string().nullable().optional(),
  title: z.string().min(1),
  kind: z.enum(QUICK_ADD_KINDS),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  time: z.string().regex(/^\d{2}:\d{2}$/).nullable(),
  durationMinutes: z.number().int().positive().nullable(),
  location: z.string().min(1).nullable(),
  /** Only Gemini sets this: the hex of the saved color or past event color it picked (it answers by name). */
  color: z.string().regex(/^#[0-9a-f]{6}$/i).nullable().optional(),
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  every: z.boolean().optional(),
  said: z.string().optional(),
});
export type QuickAddParse = z.infer<typeof quickAddParseSchema>;

/** `preview: true` returns the plan without writing (rule parser only, so typing never spends Gemini quota). */
// typedAt: when a sentence typed offline was typed (it's sent later), so "tomorrow" means the day after that.
export const quickAddRequestSchema = z.object({
  text: z.string().trim().min(1).max(500),
  preview: z.boolean().optional(),
  typedAt: z.iso.datetime({ offset: true }).optional(),
});

/** What a quick add would do: add an item, or mark an existing one done. */
export type QuickAddPlan = QuickAddAddPlan | QuickAddDonePlan;

/** Exactly what a quick add would write. Date/time are local to the user's timezone; startsAt is UTC. */
export type QuickAddAddPlan = {
  action: 'add';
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
  /** Short line for the toast and push: "Lunch with Sam at Tatte Fri 3–4pm". */
  summary: string;
};

/** The existing item a "done" sentence matched. Nothing is written until the real (non-preview) request. */
export type QuickAddDonePlan = {
  action: 'done';
  type: 'class' | 'event' | 'coursework';
  id: string;
  /** The item's own title (class name, event title or coursework title). */
  title: string;
  /** Local date of the occurrence marked done (the per-date completion key for classes and weekly events). */
  date: string;
  /** UTC start (class meeting, event) or due time (coursework) of that occurrence. */
  startsAt: string;
  /** True when completion is stored per date (classes, weekly events) rather than as is_completed. */
  perOccurrence: boolean;
  /** Classes: local start times ("HH:MM") of the meetings to mark done; every meeting that day when a day was said. */
  times?: string[];
  /** "Marked done: MATH 2341 Mon" */
  summary: string;
};

export const MAX_SPAN_DAYS = 31;
export const MAX_REQUESTS = 5;

export type QuickAddPlans = QuickAddPlan & { plans: QuickAddPlan[] };

export type QuickAddResult = QuickAddItem & { items: QuickAddItem[] };

export type QuickAddItem = {
  action: 'add' | 'done';
  /** "class" only for action "done". */
  type: 'event' | 'coursework' | 'class';
  id: string;
  title: string;
  /** Local date of the new item, or of the occurrence marked done. */
  date: string;
  summary: string;
  /** Fields filled from past events rather than the sentence (always empty for "done"). */
  filled: string[];
  /** For "done": completion is per date (Undo deletes the occurrence_completions row) rather than is_completed. */
  perOccurrence: boolean;
  /** For a class marked done: the meetings (local "HH:MM" start times) this request marked, which Undo un-marks. */
  times?: string[];
  /** The item's calendar color (an event's own, else its class's); null for the default yellow. Fills the Undo button. */
  color: string | null;
  /** Calendar URL that opens the item (used by notifications and the toast). */
  url: string;
};

/** Message for a sentence that isn't a calendar request (HTTP 422; nothing is written). */
export const UNCLEAR_MESSAGE = 'Didn’t catch that, so nothing was added.';

/** Only these leading words are stripped. Never "generate": it's a club name. */
export function stripTrigger(text: string): string {
  return text.trim().replace(/^(add|create|schedule)\b[\s:,-]*/i, '').trim();
}

/** What a quick-add key gets back for the sentence "test": proof that the Shortcut reached Penciled. Nothing is written. */
export type QuickAddTestResult = { action: 'test'; summary: string };
export const TEST_SUMMARY = 'Penciled is connected. Nothing was added.';

/**
 * "test", "Testing.", "test Penciled" (dictation adds the period): the Shortcut's connection check, answered without
 * adding anything. Only whole sentences, so "diff eq test Friday" is still an exam.
 */
export function isTestSentence(text: string): boolean {
  return /^(test|testing)( penciled)?[\s.!?]*$/i.test(stripTrigger(text));
}
