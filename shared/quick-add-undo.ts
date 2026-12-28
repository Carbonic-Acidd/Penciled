import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types.js';
import type { CompletionRow, DeletedRows, QuickAddResult, QuickAddUndo } from './quick-add.js';

type Client = SupabaseClient<Database>;
export type ItemTable = 'events' | 'coursework';
export type RowValues = Extract<QuickAddUndo, { undo: 'set' }>['values'];
export type RowSet = { table: ItemTable; id: string; values: RowValues };
type Failure = { message: string } | null;

const CHUNK = 100;
const PARALLEL = 10;

export function chunks<T>(list: T[], size = CHUNK): T[][] {
  return Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
}

export async function inParallel(tasks: (() => PromiseLike<{ error: Failure }>)[]): Promise<Failure> {
  let first: Failure = null;
  for (const group of chunks(tasks, PARALLEL)) {
    const results = await Promise.allSettled(group.map((task) => task()));
    for (const r of results) first ??= r.status === 'fulfilled' ? r.value.error : r.reason instanceof Error ? r.reason : { message: String(r.reason) };
  }
  return first;
}

export function groupSets(sets: RowSet[]): { table: ItemTable; ids: string[]; values: RowValues }[] {
  const groups = new Map<string, { table: ItemTable; ids: string[]; values: RowValues }>();
  for (const { table, id, values } of sets) {
    const key = `${table} ${JSON.stringify(values, Object.keys(values).sort())}`;
    const group = groups.get(key);
    if (!group) groups.set(key, { table, ids: [id], values });
    else group.ids.push(id);
  }
  return [...groups.values()].flatMap((g) => chunks(g.ids).map((ids) => ({ ...g, ids })));
}

const owned = <Q extends { eq: (column: 'user_id', value: string) => Q }>(query: Q, userId?: string): Q => (userId ? query.eq('user_id', userId) : query);

export function updateRows(db: Client, table: ItemTable, ids: string[], values: RowValues, userId?: string) {
  const { title, is_edited, is_completed, completed_at } = values;
  const shared = { title, is_edited, is_completed, completed_at };
  const duration_minutes = values.duration_minutes;
  const query = table === 'events'
    ? db.from('events').update({ ...shared, starts_at: values.starts_at, duration_minutes: duration_minutes ?? undefined, location: values.location, color: values.color, notes: values.notes })
    : db.from('coursework').update({ ...shared, due_at: values.due_at, duration_minutes, progress: values.progress, details: values.notes });
  return owned(query.in('id', ids), userId);
}

const undoesRow = (change: QuickAddUndo): change is Extract<QuickAddUndo, { table: ItemTable }> => change.undo === 'set' || change.undo === 'delete';

export const EVERY_WEEK = 'weekly';
export type UndoDay = { date: string; undo: QuickAddUndo[] };

export function undoByDay(undo: QuickAddUndo[]): UndoDay[] {
  const rowDay = new Map(undo.filter(undoesRow).map((change) => [`${change.table}:${change.id}`, change.date]));
  const days = new Map<string, QuickAddUndo[]>();
  for (const change of undo) {
    const date = undoesRow(change) ? rowDay.get(`${change.table}:${change.id}`) : change.date;
    if (!date) return [];
    days.set(date, [...(days.get(date) ?? []), change]);
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, changes]) => ({ date, undo: changes }));
}

async function putBack(db: Client, deleted: DeletedRows[], userId?: string): Promise<Failure> {
  const all = <T extends { user_id: string }>(rowsOf: (rows: DeletedRows) => T[]) =>
    chunks(deleted.flatMap(rowsOf).map((row) => (userId ? { ...row, user_id: userId } : row)));
  const once = { onConflict: 'id', ignoreDuplicates: true };
  const items = await inParallel([
    ...all((r) => r.events).map((rows) => () => db.from('events').upsert(rows, once)),
    ...all((r) => r.coursework).map((rows) => () => db.from('coursework').upsert(rows, once)),
  ]);
  return items ?? inParallel([
    ...all((r) => r.occurrence_completions).map((rows) => () => db.from('occurrence_completions').upsert(rows, once)),
    ...all((r) => r.review_items).map((rows) => () => db.from('review_items').upsert(rows, once)),
  ]);
}

export async function undoChanges(db: Client, undo: QuickAddUndo[], userId?: string): Promise<Failure> {
  const sets: RowSet[] = [];
  const completionIds: string[] = [];
  const restored: CompletionRow[] = [];
  const deleted: DeletedRows[] = [];
  const added: Record<ItemTable, string[]> = { events: [], coursework: [] };
  for (const change of undo) {
    if (change.undo === 'set') sets.push(change);
    else if (change.undo === 'delete') added[change.table].push(change.id);
    else if (change.undo === 'delete-completions') completionIds.push(...change.ids);
    else if (change.undo === 'restore') deleted.push(change.rows);
    else restored.push(...change.rows);
  }
  const back = await putBack(db, deleted, userId);
  const set = await inParallel(groupSets(sets).map((g) => () => updateRows(db, g.table, g.ids, g.values, userId)));
  const unmarked = await inParallel(chunks(completionIds).map((ids) => () => owned(db.from('occurrence_completions').delete().in('id', ids), userId)));
  const remarked = await inParallel(chunks(restored).map((rows) => () => db.from('occurrence_completions').upsert(
    userId ? rows.map((row) => ({ ...row, user_id: userId })) : rows,
    { onConflict: 'class_id,event_id,occurrence_date,occurrence_time', ignoreDuplicates: true },
  )));
  const removed = await inParallel((['events', 'coursework'] as const).flatMap((table) =>
    chunks(added[table]).map((ids) => () => owned(db.from(table).delete().in('id', ids).eq('source', 'quick_add').eq('is_edited', false), userId))));
  return back ?? set ?? unmarked ?? remarked ?? removed;
}

const EDIT_SLACK_MS = 5_000;

export async function unchangedSince(db: Client, undo: QuickAddUndo[], savedAt: string): Promise<{ undo: QuickAddUndo[]; changed: number; error: Failure }> {
  const after = new Date(new Date(savedAt).getTime() + EDIT_SLACK_MS).toISOString();
  const ids: Record<ItemTable, Set<string>> = { events: new Set(), coursework: new Set() };
  for (const change of undo) if (undoesRow(change)) ids[change.table].add(change.id);
  const changed = new Set<string>();
  const error = await inParallel((['events', 'coursework'] as const).flatMap((table) => chunks([...ids[table]]).map((list) => async () => {
    const { data, error } = await db.from(table).select('id').in('id', list).gt('updated_at', after);
    for (const row of data ?? []) changed.add(`${table}:${row.id}`);
    return { error };
  })));
  const isChanged = (change: QuickAddUndo) => (undoesRow(change) ? changed.has(`${change.table}:${change.id}`) : 'movedTo' in change && changed.has(`events:${change.movedTo}`));
  const kept = undo.filter((change) => !isChanged(change));
  return { undo: kept, changed: undo.length - kept.length, error };
}

export type Undone = { message: string; failed: boolean; left?: QuickAddResult };

const dayName = (day: string) => (day === EVERY_WEEK ? 'the weekly ones' : new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }));

function without(result: QuickAddResult, day: string, taken: QuickAddUndo[]): QuickAddResult {
  const gone = new Set(taken.flatMap((change) => (change.undo === 'delete' ? [change.id] : [])));
  return {
    ...result,
    items: [...result.items.filter((i) => !gone.has(i.id)), ...result.items.filter((i) => gone.has(i.id))],
    undo: result.undo.filter((change) => !taken.includes(change)),
    skipped: [...(result.skipped ?? []), `Already undone: ${dayName(day)}`],
  };
}
export type Erase = (ids: string[]) => Promise<() => void>;

export async function undoBatch(db: Client, result: QuickAddResult, erase: Erase = async () => () => {}, day?: string): Promise<Undone> {
  const { undoId, savedAt } = result;
  const taken = day ? undoByDay(result.undo).find((d) => d.date === day)?.undo ?? [] : result.undo;
  const left = day && taken.length < result.undo.length ? without(result, day, taken) : undefined;
  if (undoId) {
    const { data, error } = await db.from('quick_add_batches').select('undone_at').eq('id', undoId).maybeSingle();
    if (error) return { message: error.message, failed: true };
    if (data?.undone_at) return { message: 'That was already undone.', failed: false };
  }
  const { undo, changed, error: checkError } = savedAt ? await unchangedSince(db, taken, savedAt) : { undo: taken, changed: 0, error: null };
  if (checkError) return { message: checkError.message, failed: true };
  if (!undo.length) return { message: 'Nothing was undone: it was all changed since.', failed: false };
  const restore = await erase(undo.flatMap((change) => (change.undo === 'delete' ? [change.id] : [])));
  const error = await undoChanges(db, undo);
  if (error) {
    restore();
    return { message: error.message, failed: true };
  }
  if (undoId) {
    const { error: markError } = await db.from('quick_add_batches').update(left ? { result: left } : { undone_at: new Date().toISOString() }).eq('id', undoId);
    if (markError) console.error('[quick-add] couldn’t mark the batch undone', markError);
  }
  return { message: changed ? 'Undone, except what you changed since.' : '', failed: false, left };
}
