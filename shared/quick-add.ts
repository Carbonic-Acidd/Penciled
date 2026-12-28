import { z } from 'zod';
import { COURSEWORK_KINDS } from './coursework.js';
import type { Tables } from './database.types.js';

export const MAX_TEXT = 4000;

export const QUICK_ADD_KINDS = ['event', ...COURSEWORK_KINDS] as const;
/** add: create an item. done: mark an existing item done ("diff eq class was canceled Monday"). unclear: gibberish or an accidental press; nothing is written. */
export const QUICK_ADD_INTENTS = ['add', 'done', 'unclear'] as const;

/**
 * What a parser extracts from one sentence. Date/time are local to the user's timezone.
 * For intent "done", title/kind/date describe the item to mark done (kind "event" covers class meetings and events).
 */
export type QuickAddParse = {
  intent: (typeof QUICK_ADD_INTENTS)[number];
  /** Only Gemini sets this: the id of the user's class the sentence refers to, chosen from the list it was given. */
  classId?: string | null;
  title: string;
  kind: (typeof QUICK_ADD_KINDS)[number];
  date: string | null;
  time: string | null;
  durationMinutes: number | null;
  location: string | null;
  /** Only Gemini sets this: the hex of the saved color or past event color it picked (it answers by name). */
  color?: string | null;
  colorSaid?: boolean;
  notes?: string | null;
  until?: string | null;
  every?: boolean;
  deletes?: boolean;
  said?: string;
  refusal?: string;
};

// typedAt: when a sentence typed offline was typed (it's sent later), so "tomorrow" means the day after that.
export const quickAddRequestSchema = z.object({
  text: z.string('Didn’t hear anything.').trim().min(1, 'Didn’t hear anything.').max(MAX_TEXT, 'That’s too long to add at once.'),
  preview: z.boolean().optional(),
  typedAt: z.iso.datetime({ offset: true }).optional(),
  requestId: z.uuid().optional(),
});

export type QuickAddPlan = QuickAddAddPlan | QuickAddDonePlan | QuickAddUndonePlan | QuickAddEditPlan | QuickAddDeletePlan;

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
  notes?: string | null;
  class: { id: string; name: string } | null;
  filled: string[];
  repeat?: { weekdays: number[]; until: string | null } | null;
  /** Short line for the toast and push: "Lunch with Sam at Tatte Fri 3–4pm". */
  summary: string;
};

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

export type QuickAddUndonePlan = Omit<QuickAddDonePlan, 'action'> & { action: 'undone'; completionIds?: string[] };

export type EditFields = {
  title?: string;
  starts_at?: string;
  due_at?: string;
  duration_minutes?: number | null;
  location?: string | null;
  color?: string | null;
  notes?: string | null;
  progress?: number | null;
  is_edited?: boolean;
};

export type QuickAddEditPlan = {
  action: 'move' | 'update';
  type: 'event' | 'coursework';
  id: string;
  title: string;
  date: string;
  startsAt: string;
  set: EditFields;
  before: EditFields;
  noteEdits?: { notes: string[]; replace: boolean }[];
  summary: string;
};

export type QuickAddDeletePlan = {
  action: 'delete';
  type: 'event' | 'coursework';
  id: string;
  title: string;
  date: string;
  startsAt: string;
  weekly: boolean;
  summary: string;
};

export const MAX_SPAN_DAYS = 31;
export const MAX_REQUESTS = 100;
export const MAX_CHANGES = 200;
export const SHOWN_DETAILS = 3;

export type QuickAddPlans = QuickAddPlan & { plans: QuickAddPlan[]; details: string[]; assumptions: string[] };

export type CompletionRow = { class_id: string | null; event_id: string | null; occurrence_date: string; occurrence_time: string | null };

export type DeletedRows = {
  events: Tables<'events'>[];
  coursework: Tables<'coursework'>[];
  occurrence_completions: Tables<'occurrence_completions'>[];
  review_items: Tables<'review_items'>[];
};

export type QuickAddUndo = (
  | { undo: 'delete'; table: 'events' | 'coursework'; id: string }
  | { undo: 'delete-completions'; ids: string[] }
  | { undo: 'restore-completions'; rows: CompletionRow[] }
  | { undo: 'restore'; rows: DeletedRows }
  | { undo: 'set'; table: 'events' | 'coursework'; id: string; values: EditFields & { is_completed?: boolean; completed_at?: string | null } }
) & { date?: string };

export type QuickAddResult = QuickAddItem & {
  items: QuickAddItem[];
  undo: QuickAddUndo[];
  details: string[];
  assumptions: string[];
  undoId?: string;
  savedAt?: string;
  alert?: string;
  skipped?: string[];
};

export type AnswerItem = {
  type: 'event' | 'coursework' | 'class';
  id: string;
  title: string;
  time: string;
  detail: string;
  color: string | null;
  isDone: boolean;
  url: string;
};
export type AnswerDay = { date: string; label: string | null; items: AnswerItem[] };
export type QuickAddAnswer = {
  action: 'answer';
  summary: string;
  heading: string;
  lead: string | null;
  days: AnswerDay[];
  url: string;
  alert?: string;
};
export type QuickAddReply = QuickAddResult | QuickAddAnswer;

export type QuickAddItem = {
  action: 'add' | 'done' | 'undone' | 'move' | 'update' | 'delete';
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
const TRIGGER = /^(add|create|schedule)\b[\s:,-]*/i;
export function stripTrigger(text: string): string {
  return text.trim().replace(TRIGGER, '').trim();
}
export const startsWithAdd = (text: string) => TRIGGER.test(text.trim());

/** What a quick-add key gets back for the sentence "test": proof that the Shortcut reached Penciled. Nothing is written. */
export type QuickAddTestResult = { action: 'test'; summary: string; alert?: string };
export const TEST_SUMMARY = 'Penciled is connected. Nothing was added.';

/**
 * "test", "Testing.", "test Penciled" (dictation adds the period): the Shortcut's connection check, answered without
 * adding anything. Only whole sentences, so "diff eq test Friday" is still an exam.
 */
export function isTestSentence(text: string): boolean {
  return /^(test|testing)( penciled)?[\s.!?]*$/i.test(stripTrigger(text));
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clock = z.string().regex(/^\d{2}:\d{2}$/);
const maybe = <T extends z.ZodType>(t: T) => t.nullable().optional();

export const QUICK_ADD_OPS = ['add_event', 'add_coursework', 'mark_done', 'undo_done', 'move', 'update', 'delete', 'answer', 'unclear'] as const;

export const QUICK_ADD_ASKS = ['agenda', 'due', 'when', 'free'] as const;

export const planTargetSchema = z.object({
  type: z.enum(['class', 'event', 'coursework']),
  ids: maybe(z.array(z.string()).max(MAX_REQUESTS)),
  words: maybe(z.string()),
  from: maybe(day),
  to: maybe(day),
  weekdays: maybe(z.array(z.number().int().min(0).max(6)).max(7)),
  time: maybe(clock),
  all: maybe(z.boolean()),
});
export type PlanTarget = z.infer<typeof planTargetSchema>;

export const planActionSchema = z.object({
  op: z.enum(QUICK_ADD_OPS),
  said: maybe(z.string()),
  ask: maybe(z.enum(QUICK_ADD_ASKS)),
  target: maybe(planTargetSchema),
  title: maybe(z.string().min(1)),
  kind: maybe(z.enum(QUICK_ADD_KINDS)),
  classId: maybe(z.string()),
  date: maybe(day),
  time: maybe(clock),
  durationMinutes: maybe(z.number().int().positive()),
  location: maybe(z.string().min(1)),
  color: maybe(z.string()),
  notes: maybe(z.array(z.string()).max(MAX_REQUESTS)),
  replaceNotes: maybe(z.boolean()),
  repeatWeekdays: maybe(z.array(z.number().int().min(0).max(6)).min(1).max(7)),
  repeatUntil: maybe(day),
  toDate: maybe(day),
  toTime: maybe(clock),
  shiftDays: maybe(z.number().int().min(-366).max(366)),
  progress: maybe(z.number().int().min(0).max(100)),
  reason: maybe(z.string()),
});
export type PlanAction = z.infer<typeof planActionSchema>;

export const quickAddPlanSchema = z.object({
  reading: z.string(),
  assumptions: z.array(z.string()).max(10).default([]),
  actions: z.array(planActionSchema).max(MAX_REQUESTS),
});
export type GeminiPlan = z.infer<typeof quickAddPlanSchema>;

export const QUICK_ADD_UNDO_MS = 86_400_000;
export const QUICK_ADD_BATCH_KEEP_MS = 7 * 86_400_000;

const itemTableSchema = z.enum(['events', 'coursework']);
const completionRowSchema = z.object({ class_id: z.string().nullable(), event_id: z.string().nullable(), occurrence_date: z.string(), occurrence_time: z.string().nullable() });
const rowValuesSchema = z.object({
  title: z.string().optional(),
  starts_at: z.string().optional(),
  due_at: z.string().optional(),
  duration_minutes: z.number().nullable().optional(),
  location: z.string().nullable().optional(),
  color: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  progress: z.number().nullable().optional(),
  is_edited: z.boolean().optional(),
  is_completed: z.boolean().optional(),
  completed_at: z.string().nullable().optional(),
});
const isRow = (value: unknown) => z.looseObject({ id: z.string() }).safeParse(value).success;
const deletedRowsSchema = z.object({
  events: z.array(z.custom<Tables<'events'>>(isRow)),
  coursework: z.array(z.custom<Tables<'coursework'>>(isRow)),
  occurrence_completions: z.array(z.custom<Tables<'occurrence_completions'>>(isRow)),
  review_items: z.array(z.custom<Tables<'review_items'>>(isRow)),
});
const undoDate = { date: z.string().optional() };
const quickAddUndoSchema = z.discriminatedUnion('undo', [
  z.object({ undo: z.literal('delete'), table: itemTableSchema, id: z.string(), ...undoDate }),
  z.object({ undo: z.literal('delete-completions'), ids: z.array(z.string()), ...undoDate }),
  z.object({ undo: z.literal('restore-completions'), rows: z.array(completionRowSchema), ...undoDate }),
  z.object({ undo: z.literal('restore'), rows: deletedRowsSchema, ...undoDate }),
  z.object({ undo: z.literal('set'), table: itemTableSchema, id: z.string(), values: rowValuesSchema, ...undoDate }),
]);
const quickAddItemSchema = z.object({
  action: z.enum(['add', 'done', 'undone', 'move', 'update', 'delete']),
  type: z.enum(['event', 'coursework', 'class']),
  id: z.string(),
  title: z.string(),
  date: z.string(),
  summary: z.string(),
  filled: z.array(z.string()),
  perOccurrence: z.boolean(),
  times: z.array(z.string()).optional(),
  color: z.string().nullable(),
  url: z.string(),
});
const answerItemSchema = z.object({
  type: z.enum(['event', 'coursework', 'class']),
  id: z.string(),
  title: z.string(),
  time: z.string(),
  detail: z.string(),
  color: z.string().nullable(),
  isDone: z.boolean(),
  url: z.string(),
});
export const quickAddAnswerSchema = z.object({
  action: z.literal('answer'),
  summary: z.string(),
  heading: z.string(),
  lead: z.string().nullable(),
  days: z.array(z.object({ date: z.string(), label: z.string().nullable(), items: z.array(answerItemSchema) })),
  url: z.string(),
}) satisfies z.ZodType<QuickAddAnswer>;
export const quickAddResultSchema = quickAddItemSchema.extend({
  items: z.array(quickAddItemSchema),
  undo: z.array(quickAddUndoSchema),
  details: z.array(z.string()),
  assumptions: z.array(z.string()),
  undoId: z.string().optional(),
  savedAt: z.string().optional(),
  skipped: z.array(z.string()).optional(),
}) satisfies z.ZodType<QuickAddResult>;
