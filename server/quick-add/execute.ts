import { randomUUID } from 'node:crypto';
import type { QuickAddAddPlan, QuickAddDonePlan, QuickAddEditPlan, QuickAddItem, QuickAddPlan, QuickAddUndo, QuickAddUndonePlan } from '../../shared/quick-add.js';
import { chunks, groupSets, inParallel, undoChanges, updateRows, type ItemTable, type RowSet } from '../../shared/quick-add-undo.js';
import { hhmm } from '../../shared/completion.js';
import type { Db } from '../supabase.js';
import type { Snapshot } from './context.js';

type Toggle = QuickAddDonePlan | QuickAddUndonePlan;
type Added = QuickAddAddPlan & { id: string };
type CompletionInsert = Meeting & { id: string; user_id: string };
type Meeting = { class_id: string | null; event_id: string | null; occurrence_date: string; occurrence_time: string | null };

const COMPLETION_COLUMNS = 'id, class_id, event_id, occurrence_date, occurrence_time';
const tableOf = (type: 'event' | 'coursework' | 'class'): ItemTable => (type === 'coursework' ? 'coursework' : 'events');
const isToggle = (plan: QuickAddPlan): plan is Toggle => plan.action === 'done' || plan.action === 'undone';
const meetingKey = (id: string | null, date: string) => `${id}:${date}`;

function check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw error;
  return data;
}

async function run(tasks: Parameters<typeof inParallel>[0]) {
  const error = await inParallel(tasks);
  if (error) throw error;
}

export class PartialWriteError extends Error {}

export async function execute(db: Db, userId: string, plans: QuickAddPlan[], snap: Snapshot): Promise<{ items: QuickAddItem[]; undo: QuickAddUndo[] }> {
  const undo: QuickAddUndo[] = [];
  try {
    return await write(db, userId, plans, snap, undo);
  } catch (e) {
    const failed = await undoChanges(db, undo, userId);
    if (!failed) throw e;
    console.error('[quick-add] couldn’t take back a partial write', failed);
    throw new PartialWriteError(e instanceof Error ? e.message : String(e));
  }
}

async function write(db: Db, userId: string, plans: QuickAddPlan[], snap: Snapshot, undo: QuickAddUndo[]) {
  const added = new Map<QuickAddPlan, Added>();
  const toggles: { done: Toggle[]; undone: Toggle[] } = { done: [], undone: [] };
  const edits: QuickAddEditPlan[] = [];
  for (const plan of plans) {
    if (plan.action === 'add') added.set(plan, { ...plan, id: randomUUID() });
    else if (plan.action === 'done' || plan.action === 'undone') toggles[plan.action].push(plan);
    else edits.push(plan);
  }

  await insertAdded(db, userId, [...added.values()], undo);
  const marked = await markDone(db, userId, toggles.done, snap.now.toISOString(), undo);
  const unmarked = await markUndone(db, userId, toggles.undone, undo);
  await applyEdits(db, userId, edits, undo);

  const colorOfClass = (id: string | undefined) => snap.allClasses.find((c) => c.id === id)?.color ?? null;
  const colorOf = (type: QuickAddItem['type'], id: string) => {
    if (type === 'class') return colorOfClass(id);
    if (type === 'coursework') return colorOfClass(snap.coursework.find((w) => w.id === id)?.class_id);
    return snap.events.find((e) => e.id === id)?.color ?? null;
  };

  const items = plans.map((plan): QuickAddItem => {
    const { action, type, title, date, summary } = plan;
    const base = { action, type, title, date, summary, filled: [], perOccurrence: false };
    if (plan.action === 'add') {
      const { id } = added.get(plan)!;
      const open = plan.type === 'event' ? `event:${id}:${date}` : `coursework:${id}`;
      const color = plan.type === 'event' ? plan.color : colorOfClass(plan.class?.id);
      return { ...base, id, filled: plan.filled, color, url: `/?view=day&date=${date}&open=${open}` };
    }
    const { id, startsAt } = plan;
    const open = type === 'class' ? `class:${id}:${startsAt}` : type === 'event' ? `event:${id}:${date}` : `coursework:${id}`;
    const url = `/?view=day&date=${date}&open=${open}`;
    if (!isToggle(plan)) return { ...base, id, color: plan.set.color !== undefined ? plan.set.color : colorOf(type, id), url };
    const written = plan.action === 'done' ? marked : unmarked;
    const times = type === 'class' ? { times: written.get(meetingKey(id, date)) ?? [] } : {};
    return { ...base, id, perOccurrence: plan.perOccurrence, ...times, color: colorOf(type, id), url };
  });
  return { items, undo };
}

async function insertAdded(db: Db, userId: string, plans: Added[], undo: QuickAddUndo[]) {
  const events = plans.filter((p) => p.type === 'event');
  const work = plans.filter((p) => p.type === 'coursework');
  if (events.length) {
    undo.push(...events.map((p) => ({ undo: 'delete' as const, table: 'events' as const, id: p.id })));
    check(await db.from('events').insert(events.map((p) => ({
      id: p.id, user_id: userId, title: p.title, starts_at: p.startsAt, duration_minutes: p.durationMinutes ?? 60,
      location: p.location, color: p.color, source: 'quick_add',
      repeat: p.repeat ? 'weekly' : 'once', weekdays: p.repeat?.weekdays ?? [], repeat_until: p.repeat?.until ?? null,
    }))));
  }
  if (work.length) {
    undo.push(...work.map((p) => ({ undo: 'delete' as const, table: 'coursework' as const, id: p.id })));
    check(await db.from('coursework').insert(work.map((p) => ({
      id: p.id, user_id: userId, class_id: p.class!.id, kind: p.kind, title: p.title, due_at: p.startsAt,
      duration_minutes: p.durationMinutes, source: 'quick_add',
    }))));
  }
}

async function markDone(db: Db, userId: string, plans: Toggle[], now: string, undo: QuickAddUndo[]) {
  const times = new Map<string, string[]>();
  const rows = plans.filter((p) => p.perOccurrence).flatMap((p): CompletionInsert[] => {
    const row = { user_id: userId, occurrence_date: p.date };
    return p.type === 'class'
      ? (p.times ?? []).map((t) => ({ ...row, id: randomUUID(), class_id: p.id, event_id: null, occurrence_time: t }))
      : [{ ...row, id: randomUUID(), class_id: null, event_id: p.id, occurrence_time: null }];
  });
  if (rows.length) {
    const entry = { undo: 'delete-completions' as const, ids: rows.map((r) => r.id) };
    undo.push(entry);
    const inserted = check(await db.from('occurrence_completions')
      .upsert(rows, { onConflict: 'class_id,event_id,occurrence_date,occurrence_time', ignoreDuplicates: true })
      .select(COMPLETION_COLUMNS)) ?? [];
    entry.ids = inserted.map((r) => r.id);
    addTimes(times, inserted);
  }

  for (const table of ['events', 'coursework'] as const) {
    const ids = plans.filter((p) => !p.perOccurrence && tableOf(p.type) === table).map((p) => p.id);
    for (const chunk of chunks(ids)) {
      const entries = chunk.map((id) => ({ undo: 'set' as const, table, id, values: { is_completed: false, completed_at: null } }));
      const start = undo.length;
      undo.push(...entries);
      const changed = check(await db.from(table).update({ is_completed: true, completed_at: now })
        .eq('user_id', userId).in('id', chunk).eq('is_completed', false).select('id')) ?? [];
      const ours = new Set(changed.map((r) => r.id));
      undo.splice(start, entries.length, ...entries.filter((e) => ours.has(e.id)));
    }
  }
  return times;
}

function addTimes(times: Map<string, string[]>, rows: Meeting[]) {
  for (const r of rows) {
    if (!r.class_id || !r.occurrence_time) continue;
    const key = meetingKey(r.class_id, r.occurrence_date);
    times.set(key, [...(times.get(key) ?? []), hhmm(r.occurrence_time)].sort());
  }
}

async function markUndone(db: Db, userId: string, plans: Toggle[], undo: QuickAddUndo[]) {
  const times = new Map<string, string[]>();
  const completionIds = plans.flatMap((p) => (p.action === 'undone' && p.perOccurrence ? p.completionIds ?? [] : []));
  for (const chunk of chunks(completionIds)) {
    const found = check(await db.from('occurrence_completions').select(COMPLETION_COLUMNS).eq('user_id', userId).in('id', chunk)) ?? [];
    undo.push({ undo: 'restore-completions', rows: found.map(({ class_id, event_id, occurrence_date, occurrence_time }) => ({ class_id, event_id, occurrence_date, occurrence_time })) });
    check(await db.from('occurrence_completions').delete().eq('user_id', userId).in('id', chunk));
    addTimes(times, found);
  }

  for (const table of ['events', 'coursework'] as const) {
    const ids = plans.filter((p) => !p.perOccurrence && tableOf(p.type) === table).map((p) => p.id);
    for (const chunk of chunks(ids)) {
      const found = check(await db.from(table).select('id, completed_at').eq('user_id', userId).in('id', chunk).eq('is_completed', true)) ?? [];
      undo.push(...found.map((r) => ({ undo: 'set' as const, table, id: r.id, values: { is_completed: true, completed_at: r.completed_at } })));
      check(await db.from(table).update({ is_completed: false, completed_at: null }).eq('user_id', userId).in('id', chunk));
    }
  }
  return times;
}

async function applyEdits(db: Db, userId: string, plans: QuickAddEditPlan[], undo: QuickAddUndo[]) {
  const rows = new Map<string, { set: RowSet; before: RowSet }>();
  for (const { type, id, set, before } of plans) {
    const table = tableOf(type);
    const row = rows.get(`${table}:${id}`);
    rows.set(`${table}:${id}`, {
      set: { table, id, values: { ...row?.set.values, ...set } },
      before: { table, id, values: { ...before, ...row?.before.values } },
    });
  }
  const all = [...rows.values()];
  undo.push(...all.map((r) => ({ undo: 'set' as const, ...r.before })));
  await run(groupSets(all.map((r) => r.set)).map((g) => () => updateRows(db, g.table, g.ids, g.values, userId)));
}
