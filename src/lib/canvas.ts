import type { Tables } from '../../shared/database.types';
import { api } from './api';
import { notifyDataChanged } from './data-events';
import { supabase } from './supabase';

export type CanvasStatus = { connected: boolean; usingFixtures: boolean; hint: string | null };
export type SyncResult = { connected: false } | { connected: true; newItems: number; changedItems: number; unmatchedCourses: number };
export type LoadedCanvas = { status: CanvasStatus | null; courses: Tables<'canvas_courses'>[]; classes: { id: string; name: string }[] };

let cached: LoadedCanvas | null = null;
let inflight: Promise<LoadedCanvas> | null = null;
let checking: Promise<CanvasStatus | null>;
let latest = 0;

export const cachedCanvas = () => cached;

export function fetchCanvas(fresh = false): Promise<LoadedCanvas> {
  if (inflight && !fresh) return inflight;
  const mine = ++latest;
  const status = (checking = api<CanvasStatus>('/api/canvas-feed').catch(() => null));
  inflight = (async () => {
    try {
      const [s, c, k] = await Promise.all([
        status,
        supabase.from('canvas_courses').select('*').order('name'),
        supabase.from('classes').select('id, name').order('name'),
      ]);
      const loaded = { status: s, courses: c.data ?? [], classes: k.data ?? [] };
      if (mine === latest) cached = loaded;
      return loaded;
    } finally {
      if (mine === latest) inflight = null;
    }
  })();
  return inflight;
}

export function fetchCanvasStatus(fresh = false) {
  void fetchCanvas(fresh).catch(() => {});
  return checking;
}

export function preloadCanvas() {
  void fetchCanvasStatus();
}
supabase.auth.onAuthStateChange((event) => {
  if (event !== 'SIGNED_OUT') return;
  latest++;
  cached = null;
  inflight = null;
});

export async function syncCanvas() {
  const r = await api<SyncResult>('/api/canvas-sync', {});
  notifyDataChanged();
  return r;
}

export async function connectCanvas(url: string, onSaved: () => void = () => {}): Promise<{ sync: SyncResult } | { syncError: string }> {
  await api('/api/canvas-feed', { url });
  if (cached?.status) cached = { ...cached, status: { ...cached.status, connected: true } };
  onSaved();
  try {
    return { sync: await syncCanvas() };
  } catch (e) {
    return { syncError: (e as Error).message };
  } finally {
    void fetchCanvasStatus(true);
  }
}
