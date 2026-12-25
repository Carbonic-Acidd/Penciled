import { useSyncExternalStore } from 'react';
import type { Tables } from '../../../shared/database.types';
import { read, setCached, useCached } from '../../lib/cache';
import { isOnline } from '../../lib/online';
import { supabase } from '../../lib/supabase';

export type ScratchTab = Omit<Tables<'scratch_tabs'>, 'updated_at'>;
export type TabEdit = Partial<Pick<ScratchTab, 'name' | 'color' | 'body'>>;
type Owner = Pick<Tables<'profiles'>, 'user_id' | 'scratch_pad' | 'created_at'>;
type Pending = { tab: ScratchTab; failed: boolean } & ({ kind: 'save'; changes: TabEdit } | { kind: 'remove' });

export const NAME_MAX = 40;
const SAVE_AFTER_MS = 600;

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

export function editTab(tab: ScratchTab, changes: TabEdit) {
  const was = pending.get(tab.id);
  setPending(tab.id, { kind: 'save', tab, changes: { ...(was?.kind === 'save' && was.changes), ...changes }, failed: false });
  clearTimeout(timer);
  timer = setTimeout(() => void flushTabs(tab.user_id), SAVE_AFTER_MS);
}

export function addTab(tabs: ScratchTab[]): ScratchTab {
  const { user_id } = tabs[0];
  for (const t of tabs) if (!savedTabs(user_id)?.some((s) => s.id === t.id)) editTab(t, {});
  let n = tabs.length + 1;
  while (tabs.some((t) => t.name === `Note ${n}`)) n++;
  const newest = Math.max(...tabs.map((t) => Date.parse(t.created_at)));
  const tab = { user_id, id: crypto.randomUUID(), name: `Note ${n}`, color: null, body: '', created_at: new Date(Math.max(Date.now(), newest + 1)).toISOString() };
  editTab(tab, {});
  return tab;
}

export function removeTab(tab: ScratchTab) {
  setPending(tab.id, { kind: 'remove', tab, failed: false });
  void flushTabs(tab.user_id);
}

export function flushTabs(userId: string): Promise<void> {
  last = last.catch(() => {}).then(() => sendPending(userId));
  return last;
}

async function sendPending(userId: string) {
  for (const id of pending.keys()) {
    const p = pending.get(id);
    if (p?.tab.user_id !== userId) continue;
    const landed = await send(p);
    if (pending.get(id) === p) setPending(id, landed ? null : { ...p, failed: true });
  }
}

async function send(p: Pending): Promise<boolean> {
  const { user_id, id } = p.tab;
  const saved = savedTabs(user_id);
  if (!saved || !isOnline()) return false;
  const known = saved.some((t) => t.id === id);
  const { error } = p.kind === 'remove'
    ? await supabase.from('scratch_tabs').delete().match({ user_id, id })
    : await supabase.from('scratch_tabs').upsert(known ? { user_id, id, ...p.changes } : { ...p.tab, ...p.changes });
  if (error) return false;
  if (savedTabs(user_id)) setCached<ScratchTab[]>(cacheKey(user_id), (tabs = []) => apply(tabs, p));
  return true;
}

function apply(tabs: ScratchTab[], p: Pending): ScratchTab[] {
  const others = tabs.filter((t) => t.id !== p.tab.id);
  if (p.kind === 'remove') return others;
  const base = tabs.find((t) => t.id === p.tab.id) ?? p.tab;
  return [...others, { ...base, ...p.changes }].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
}

export function tabsFor(owner: Owner | null, saved: ScratchTab[] | undefined) {
  const mine = [...pending.values()].filter((p) => p.tab.user_id === owner?.user_id);
  const failure = mine.find((p) => p.failed);
  const status = mine.some((p) => !p.failed) ? 'saving' as const : failure ? 'failed' as const : 'saved' as const;
  if (!owner || !saved) return { tabs: [], status, failure };
  const tabs = mine.reduce(apply, saved);
  const oldNote: ScratchTab = { user_id: owner.user_id, id: owner.user_id, name: 'Notes', color: null, body: owner.scratch_pad, created_at: owner.created_at };
  return { tabs: tabs.length ? tabs : [oldNote], status, failure };
}

async function fetchTabs(): Promise<ScratchTab[]> {
  const { data, error } = await supabase.from('scratch_tabs').select('user_id, id, name, color, body, created_at').order('created_at');
  if (error) throw error;
  return data;
}

export function useScratchTabs(owner: Owner | null) {
  const { data } = useCached(owner && cacheKey(owner.user_id), fetchTabs, { keep: 1 });
  useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => pending);
  return tabsFor(owner, data);
}
