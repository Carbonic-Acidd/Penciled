import { randomUUID } from 'node:crypto';
import type { QuickAddAddPlan, QuickAddDeletePlan, QuickAddDonePlan, QuickAddEditPlan, QuickAddItem, QuickAddPlan, QuickAddUndo, QuickAddUndonePlan } from '../../shared/quick-add.js';
import { EVERY_WEEK, chunks, groupSets, inParallel, undoChanges, updateRows, type ItemTable, type RowSet } from '../../shared/quick-add-undo.js';
import { hhmm } from '../../shared/completion.js';
import { completionDate } from '../../shared/recurrence.js';
import { utcToZoned } from '../../shared/time.js';
import type { Db } from '../supabase.js';
import type { Snapshot } from './context.js';
import { shortName } from './plan-done.js';

type Toggle = (QuickAddDonePlan | QuickAddUndonePlan) & { movedTo?: { id: string; date: string } };
type Added = QuickAddAddPlan & { id: string };
type CompletionInsert = Meeting & { id: string; user_id: string };
type Meeting = { class_id: string | null; event_id: string | null; occurrence_date: string; occurrence_time: string | null };

const COMPLETION_COLUMNS = 'id, class_id, event_id, occurrence_date, occurrence_time';
const tableOf = (type: 'event' | 'coursework' | 'class'): ItemTable => (type === 'coursework' ? 'coursework' : 'events');
const openKey = ({ type, id, date, startsAt }: Pick<Toggle, 'type' | 'id' | 'date' | 'startsAt'>) =>
  type === 'class' ? `class:${id}:${startsAt}` : type === 'event' ? `event:${id}:${date}` : `coursework:${id}`;
const meetingKey = (id: string | null, date: string) => `${id}:${date}`;
const dateOf = (plans: Toggle[]) => new Map(plans.map((p) => [p.id, p.date]));

function byDate<T extends { id: string }>(rows: T[], dateOf: Map<string, string>): [string, T[]][] {
  const days = new Map<string, T[]>();
  for (const r of rows) days.set(dateOf.get(r.id)!, [...(days.get(dateOf.get(r.id)!) ?? []), r]);
  return [...days];
}

function check<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw error;
  return data;
}

async function run(tasks: Parameters<typeof inParallel>[0]) {
  const error = await inParallel(tasks);
  if (error) throw error;
}

export async function execute(db: Db, userId: string, plans: QuickAddPlan[], snap: Snapshot): Promise<{ items: QuickAddItem[]; undo: QuickAddUndo[] }> {
  const undo: QuickAddUndo[] = [];
  try {
    return await write(db, userId, plans, snap, undo);
  } catch (e) {
    const failed = await undoChanges(db, undo, userId);
    if (failed) console.error('[quick-add] couldn’t take back a partial write', failed);
    throw e;
  }
}

async function write(db: Db, userId: string, plans: QuickAddPlan[], snap: Snapshot, undo: QuickAddUndo[]) {
  const added = new Map<QuickAddPlan, Added>();
  const toggles: { done: Toggle[]; undone: Toggle[] } = { done: [], undone: [] };
  const edits: QuickAddEditPlan[] = [];
  const deletes: QuickAddDeletePlan[] = [];
  for (const plan of plans) {
    if (plan.action === 'add') added.set(plan, { ...plan, id: randomUUID() });
    else if ('occurrence' in plan) {
      const id = randomUUID();
      added.set(plan, { ...plan.added, id });
      toggles.done.push({ ...plan.occurrence, movedTo: { id, date: plan.date } });
    }
    else if (plan.action === 'done' || plan.action === 'undone') toggles[plan.action].push(plan);
    else if (plan.action === 'delete') deletes.push(plan);
    else edits.push(plan);
  }

  await insertAdded(db, userId, [...added.values()], undo);
  const marked = await markDone(db, userId, toggles.done, snap, undo);
  const unmarked = await markUndone(db, userId, toggles.undone, undo);
  const weekly = new Set(snap.events.filter((e) => e.repeat === 'weekly').map((e) => e.id));
  await applyEdits(db, userId, edits, weekly, undo);
  await deleteItems(db, userId, deletes, undo);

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
    if ('occurrence' in plan) {
      const { id } = added.get(plan)!;
      const moved = { key: openKey(plan.occurrence), name: plan.occurrence.type === 'class' ? shortName(title) : title, from: plan.occurrence.startsAt, to: plan.startsAt };
      return { ...base, id, color: plan.added.color, moved, url: `/?view=day&date=${date}&open=event:${id}:${date}` };
    }
    if (plan.action === 'delete') return { ...base, id: plan.id, color: colorOf(type, plan.id), url: `/?view=day&date=${date}` };
    const { id, startsAt } = plan;
    const url = `/?view=day&date=${date}&open=${openKey(plan)}`;
    if ('set' in plan) {
      const from = plan.action === 'move' ? plan.before.starts_at ?? plan.before.due_at : undefined;
      const moved = from && { key: openKey({ type: plan.type, id, date: utcToZoned(new Date(from), snap.tz).date, startsAt: from }), name: title, from, to: startsAt };
      return { ...base, id, color: plan.set.color !== undefined ? plan.set.color : colorOf(type, id), ...(moved ? { moved } : {}), url };
    }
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
    undo.push(...events.map((p) => ({ undo: 'delete' as const, table: 'events' as const, id: p.id, date: p.repeat ? EVERY_WEEK : p.date })));
    check(await db.from('events').insert(events.map((p) => ({
      id: p.id, user_id: userId, title: p.title, starts_at: p.startsAt, duration_minutes: p.durationMinutes ?? 60,
      location: p.location, color: p.color, notes: p.notes ?? null, link: p.link ?? null, source: 'quick_add',
      repeat: p.repeat ? 'weekly' : 'once', weekdays: p.repeat?.weekdays ?? [], repeat_until: p.repeat?.until ?? null,
    }))));
  }
  if (work.length) {
    undo.push(...work.map((p) => ({ undo: 'delete' as const, table: 'coursework' as const, id: p.id, date: p.date })));
    check(await db.from('coursework').insert(work.map((p) => ({
      id: p.id, user_id: userId, class_id: p.class!.id, kind: p.kind, title: p.title, due_at: p.startsAt,
      duration_minutes: p.durationMinutes, details: p.notes ?? null, source: 'quick_add',
    }))));
  }
}

async function markDone(db: Db, userId: string, plans: Toggle[], snap: Snapshot, undo: QuickAddUndo[]) {
  const times = new Map<string, string[]>();
  const planned = new Map<string, string>();
  const movedTo = new Map<string, string>();
  const rows = plans.filter((p) => p.perOccurrence).flatMap((p): CompletionInsert[] => {
    const event = snap.events.find((e) => e.id === p.id);
    const row = { user_id: userId, occurrence_date: event ? completionDate(event, { date: p.date, startsAt: new Date(p.startsAt) }) : p.date };
    const marks = p.type === 'class'
      ? (p.times ?? []).map((t) => ({ ...row, id: randomUUID(), class_id: p.id, event_id: null, occurrence_time: t }))
      : [{ ...row, id: randomUUID(), class_id: null, event_id: p.id, occurrence_time: null }];
    for (const { id } of marks) {
      planned.set(id, p.movedTo?.date ?? p.date);
      if (p.movedTo) movedTo.set(id, p.movedTo.id);
    }
    return marks;
  });
  if (rows.length) {
    const start = undo.length;
    undo.push({ undo: 'delete-completions', ids: rows.map((r) => r.id) });
    const inserted = check(await db.from('occurrence_completions')
      .upsert(rows, { onConflict: 'class_id,event_id,occurrence_date,occurrence_time', ignoreDuplicates: true })
      .select(COMPLETION_COLUMNS)) ?? [];
    undo.splice(
      start, 1,
      ...byDate(inserted.filter((r) => !movedTo.has(r.id)), planned).map(([date, day]) => ({ undo: 'delete-completions' as const, ids: day.map((r) => r.id), date })),
      ...inserted.filter((r) => movedTo.has(r.id)).map(({ id }) => ({ undo: 'delete-completions' as const, ids: [id], date: planned.get(id), movedTo: movedTo.get(id) })),
    );
    addTimes(times, inserted);
  }

  const dates = dateOf(plans);
  for (const table of ['events', 'coursework'] as const) {
    const ids = plans.filter((p) => !p.perOccurrence && tableOf(p.type) === table).map((p) => p.id);
    for (const chunk of chunks(ids)) {
      const entries = chunk.map((id) => ({ undo: 'set' as const, table, id, values: { is_completed: false, completed_at: null }, date: dates.get(id) }));
      const start = undo.length;
      undo.push(...entries);
      const changed = check(await db.from(table).update({ is_completed: true, completed_at: snap.now.toISOString() })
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
  const planned = new Map(plans.flatMap((p) => (p.action === 'undone' ? (p.completionIds ?? []).map((id): [string, string] => [id, p.date]) : [])));
  const completionIds = plans.flatMap((p) => (p.action === 'undone' && p.perOccurrence ? p.completionIds ?? [] : []));
  for (const chunk of chunks(completionIds)) {
    const found = check(await db.from('occurrence_completions').select(COMPLETION_COLUMNS).eq('user_id', userId).in('id', chunk)) ?? [];
    undo.push(...byDate(found, planned).map(([date, day]) => ({
      undo: 'restore-completions' as const, date,
      rows: day.map(({ class_id, event_id, occurrence_date, occurrence_time }) => ({ class_id, event_id, occurrence_date, occurrence_time })),
    })));
    check(await db.from('occurrence_completions').delete().eq('user_id', userId).in('id', chunk));
    addTimes(times, found);
  }

  const dates = dateOf(plans);
  for (const table of ['events', 'coursework'] as const) {
    const ids = plans.filter((p) => !p.perOccurrence && tableOf(p.type) === table).map((p) => p.id);
    for (const chunk of chunks(ids)) {
      const found = check(await db.from(table).select('id, completed_at').eq('user_id', userId).in('id', chunk).eq('is_completed', true)) ?? [];
      undo.push(...found.map((r) => ({ undo: 'set' as const, table, id: r.id, values: { is_completed: true, completed_at: r.completed_at }, date: dates.get(r.id) })));
      check(await db.from(table).update({ is_completed: false, completed_at: null }).eq('user_id', userId).in('id', chunk));
    }
  }
  return times;
}

async function applyEdits(db: Db, userId: string, plans: QuickAddEditPlan[], weekly: Set<string>, undo: QuickAddUndo[]) {
  const rows = new Map<string, { set: RowSet; before: RowSet; date: string }>();
  for (const { type, id, set, before, date } of plans) {
    const table = tableOf(type);
    const row = rows.get(`${table}:${id}`);
    rows.set(`${table}:${id}`, {
      set: { table, id, values: { ...row?.set.values, ...set } },
      before: { table, id, values: { ...before, ...row?.before.values } },
      date: weekly.has(id) ? EVERY_WEEK : date,
    });
  }
  const all = [...rows.values()];
  undo.push(...all.map((r) => ({ undo: 'set' as const, ...r.before, date: r.date })));
  await run(groupSets(all.map((r) => r.set)).map((g) => () => updateRows(db, g.table, g.ids, g.values, userId)));
}

async function deleteItems(db: Db, userId: string, plans: QuickAddDeletePlan[], undo: QuickAddUndo[]) {
  const none = { events: [], coursework: [], occurrence_completions: [], review_items: [] };
  const dates = new Map(plans.map((p) => [p.id, p.weekly ? EVERY_WEEK : p.date]));
  const idsOf = (type: QuickAddDeletePlan['type']) => chunks(plans.filter((p) => p.type === type).map((p) => p.id));
  for (const ids of idsOf('event')) {
    const [events, marks] = await Promise.all([
      db.from('events').select('*').eq('user_id', userId).in('id', ids),
      db.from('occurrence_completions').select('*').eq('user_id', userId).in('event_id', ids),
    ]);
    const completions = check(marks) ?? [];
    undo.push(...(check(events) ?? []).map((event) => ({
      undo: 'restore' as const, date: dates.get(event.id), rows: { ...none, events: [event], occurrence_completions: completions.filter((c) => c.event_id === event.id) },
    })));
    check(await db.from('events').delete().eq('user_id', userId).in('id', ids));
  }
  for (const ids of idsOf('coursework')) {
    const [coursework, reviews] = await Promise.all([
      db.from('coursework').select('*').eq('user_id', userId).in('id', ids),
      db.from('review_items').select('*').eq('user_id', userId).in('coursework_id', ids),
    ]);
    const waiting = check(reviews) ?? [];
    undo.push(...(check(coursework) ?? []).map((work) => ({
      undo: 'restore' as const, date: dates.get(work.id), rows: { ...none, coursework: [work], review_items: waiting.filter((r) => r.coursework_id === work.id) },
    })));
    check(await db.from('coursework').delete().eq('user_id', userId).in('id', ids));
  }
}
