import { useSyncExternalStore } from 'react';
import type { Tables } from '../../../shared/database.types';
import { read, revalidate, setCached, useCached } from '../../lib/cache';
import { isOnline, onBackOnline } from '../../lib/online';
import { supabase } from '../../lib/supabase';
import { updateProfile } from '../../lib/use-profile';

export type ScratchTab = Omit<Tables<'scratch_tabs'>, 'updated_at'>;
export type TabEdit = Partial<Pick<ScratchTab, 'name' | 'color' | 'body' | 'position'>>;
type Owner = Pick<Tables<'profiles'>, 'user_id' | 'scratch_pad' | 'created_at'>;
type Pending = { kind: 'save' | 'remove'; tab: ScratchTab; changes: TabEdit; failed: boolean; knownBodies: Set<string> };

export const NAME_MAX = 40;
const FROM_ELSEWHERE = ' (other device)';
const SAVE_AFTER_MS = 600;
const COLUMNS = 'user_id, id, name, color, body, created_at, position, updated_at';

const versions = new Map<string, { body: string; updated_at: string }>();
let pending: ReadonlyMap<string, Pending> = new Map();
let last: Promise<void> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

const cacheKey = (userId: string) => `scratch-tabs:${userId}`;
const savedTabs = (userId: string) => read<ScratchTab[]>(cacheKey(userId)).data;

function setPending(id: string, next: Pending | null) {
  const all = new Map(pending);
  if (next) all.set(id, next);
  else all.delete(id);
  pending = all;
  listeners.forEach((l) => l());
}

export const latestBody = (tab: ScratchTab) => pending.get(tab.id)?.changes.body ?? tab.body;

export function editTab(tab: ScratchTab, changes: TabEdit) {
  const before = pending.get(tab.id);
  const knownBodies = before?.changes.body === undefined ? new Set([tab.body]) : before.knownBodies;
  setPending(tab.id, { kind: 'save', tab, changes: { ...before?.changes, ...changes }, failed: false, knownBodies });
  clearTimeout(timer);
  timer = setTimeout(() => void flushTabs(tab.user_id), SAVE_AFTER_MS);
}

export function addTab(tabs: ScratchTab[]): ScratchTab {
  const { user_id } = tabs[0];
  for (const t of tabs) if (!savedTabs(user_id)?.some((s) => s.id === t.id)) editTab(t, {});
  let n = tabs.length + 1;
  while (tabs.some((t) => t.name === `Note ${n}`)) n++;
  const tab = lastTab(tabs, { name: `Note ${n}`, color: null, body: '' });
  editTab(tab, {});
  return tab;
}

function lastTab(tabs: ScratchTab[], content: Pick<ScratchTab, 'name' | 'color' | 'body'>): ScratchTab {
  const newest = Math.max(...tabs.map(place));
  return { ...content, user_id: tabs[0].user_id, id: crypto.randomUUID(), created_at: new Date(Math.max(Date.now(), newest + 1)).toISOString(), position: null };
}

export function moveTab(tabs: ScratchTab[], id: string, to: number) {
  const tab = tabs.find((t) => t.id === id);
  const others = withoutTab(tabs, id);
  to = Math.max(0, Math.min(to, others.length));
  if (!tab || tabs.indexOf(tab) === to) return;
  const before = to > 0 ? place(others[to - 1]) : place(others[0]) - 2000;
  const after = to < others.length ? place(others[to]) : before + 2000;
  const position = (before + after) / 2;
  if (before < position && position < after) return editTab(tab, { position });
  others.splice(to, 0, tab);
  others.forEach((t, i) => editTab(t, { position: i }));
}

export function removeTab(tab: ScratchTab) {
  const before = pending.get(tab.id);
  setPending(tab.id, { kind: 'remove', tab, changes: before?.changes ?? {}, failed: false, knownBodies: before?.knownBodies ?? new Set([tab.body]) });
  void flushTabs(tab.user_id);
}

export function flushTabs(userId: string): Promise<void> {
  last = last.catch(() => {}).then(() => sendPending(userId));
  return last;
}

function flushEveryone() {
  for (const userId of new Set([...pending.values()].map((p) => p.tab.user_id))) void flushTabs(userId);
}

onBackOnline(flushEveryone);
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushEveryone());
}

async function sendPending(userId: string) {
  let oldNoteFailed = false;
  for (const id of pending.keys()) {
    const p = pending.get(id);
    if (p?.tab.user_id !== userId) continue;
    const landed = !oldNoteFailed && await send(p);
    if (!landed && isOldNote(p.tab)) oldNoteFailed = true;
    if (pending.get(id) === p) setPending(id, landed ? null : { ...p, failed: true });
  }
}

async function send(p: Pending): Promise<boolean> {
  const { user_id, id } = p.tab;
  if (!savedTabs(user_id) || !isOnline()) return false;
  const table = () => supabase.from('scratch_tabs');

  if (p.kind === 'remove') {
    const { error } = await table().delete().match({ user_id, id });
    if (error) return false;
    keep(user_id, (tabs) => apply(tabs, p));
    if (isOldNote(p.tab)) await updateProfile({ scratch_pad: '' }, user_id).catch(() => {});
    return true;
  }

  const changed = Object.keys(p.changes).length > 0;
  const { body } = p.changes;
  let version: string | undefined;
  if (body !== undefined) {
    const seen = versions.get(id);
    if (seen && p.knownBodies.has(seen.body)) version = seen.updated_at;
    else {
      const { data: found, error } = await table().select(COLUMNS).match({ user_id, id }).maybeSingle();
      if (error || (found && !await keepOtherText(p, remember(found), body))) return false;
      version = found?.updated_at;
    }
    p.knownBodies.add(body);
  }
  if (version || (changed && body === undefined)) {
    const { data, error } = await table().update(p.changes).match({ user_id, id, ...(version && { updated_at: version }) }).select(COLUMNS);
    if (error) return false;
    if (data.length) return keep(user_id, (tabs) => withTab(tabs, remember(data[0])));
    if (version) {
      versions.delete(id);
      return send(p);
    }
  }
  const { data, error } = await table().upsert({ ...p.tab, ...p.changes }, { ignoreDuplicates: true }).select(COLUMNS);
  if (error) return false;
  if (data.length) return keep(user_id, (tabs) => withTab(tabs, remember(data[0])));
  if (body !== undefined) return send(p);
  await revalidate(cacheKey(user_id));
  return !changed;
}

function remember({ updated_at, ...tab }: Tables<'scratch_tabs'>): ScratchTab {
  versions.set(tab.id, { body: tab.body, updated_at });
  return tab;
}

async function keepOtherText(p: Pending, current: ScratchTab, body: string): Promise<boolean> {
  if (!p.knownBodies.has(current.body) && !body.includes(current.body)) {
    const name = [...current.name].slice(0, NAME_MAX - FROM_ELSEWHERE.length).join('').trimEnd() + FROM_ELSEWHERE;
    const copy = lastTab([current, ...(savedTabs(current.user_id) ?? [])], { name, color: current.color, body: current.body });
    const { error } = await supabase.from('scratch_tabs').insert(copy);
    if (error) return false;
    keep(current.user_id, (tabs) => withTab(tabs, copy));
  }
  p.knownBodies.add(current.body);
  return true;
}

function keep(userId: string, update: (tabs: ScratchTab[]) => ScratchTab[]): true {
  if (savedTabs(userId)) setCached<ScratchTab[]>(cacheKey(userId), (tabs = []) => update(tabs));
  return true;
}

const isOldNote = (tab: ScratchTab) => tab.id === tab.user_id;
const place = (tab: ScratchTab) => tab.position ?? Date.parse(tab.created_at);
const inOrder = (tabs: ScratchTab[]) =>
  tabs.sort((a, b) => place(a) - place(b) || Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id));
const withoutTab = (tabs: ScratchTab[], id: string) => tabs.filter((t) => t.id !== id);
const withTab = (tabs: ScratchTab[], tab: ScratchTab) =>
  inOrder([...withoutTab(tabs, tab.id), tab]);

function apply(tabs: ScratchTab[], p: Pending): ScratchTab[] {
  if (p.kind === 'remove') return withoutTab(tabs, p.tab.id);
  return withTab(tabs, { ...(tabs.find((t) => t.id === p.tab.id) ?? p.tab), ...p.changes });
}

export function tabsFor(owner: Owner | null, saved: ScratchTab[] | undefined) {
  const mine = [...pending.values()].filter((p) => p.tab.user_id === owner?.user_id);
  const failure = mine.find((p) => p.failed);
  const status = mine.some((p) => !p.failed) ? 'saving' as const : failure ? 'failed' as const : 'saved' as const;
  if (!owner || !saved) return { tabs: [], status, failure };
  const tabs = mine.reduce(apply, saved);
  const oldNote: ScratchTab = { user_id: owner.user_id, id: owner.user_id, name: 'Notes', color: null, body: owner.scratch_pad, created_at: owner.created_at, position: null };
  return { tabs: tabs.length ? tabs : [oldNote], status, failure };
}

async function fetchTabs(): Promise<ScratchTab[]> {
  const { data, error } = await supabase.from('scratch_tabs').select(COLUMNS).order('created_at');
  if (error) throw error;
  return inOrder(data.map(remember));
}

export const refreshTabs = (userId: string) => void revalidate(cacheKey(userId));

export function useScratchTabs(owner: Owner | null) {
  const { data } = useCached(owner && cacheKey(owner.user_id), fetchTabs, { keep: 1 });
  useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => pending);
  return tabsFor(owner, data);
}
