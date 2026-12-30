import type { Tables } from '../../shared/database.types';
import { api } from './api';
import { supabase } from './supabase';

type CanvasStatus = { connected: boolean; usingFixtures: boolean; hint: string | null };
export type LoadedCanvas = { status: CanvasStatus | null; courses: Tables<'canvas_courses'>[]; classes: { id: string; name: string }[] };

let cached: LoadedCanvas | null = null;
let inflight: Promise<LoadedCanvas> | null = null;
let latest = 0;

export const cachedCanvas = () => cached;

export function fetchCanvas(fresh = false): Promise<LoadedCanvas> {
  if (inflight && !fresh) return inflight;
  const mine = ++latest;
  inflight = (async () => {
    try {
      const [s, c, k] = await Promise.all([
        api<CanvasStatus>('/api/canvas-feed').catch(() => null),
        supabase.from('canvas_courses').select('*').order('name'),
        supabase.from('classes').select('id, name').order('name'),
      ]);
      const loaded = { status: s ?? cached?.status ?? null, courses: c.data ?? cached?.courses ?? [], classes: k.data ?? cached?.classes ?? [] };
      if (mine === latest) cached = loaded;
      return loaded;
    } finally {
      if (mine === latest) inflight = null;
    }
  })();
  return inflight;
}

export function setCanvasConnected(connected: boolean) {
  latest++;
  inflight = null;
  cached = { courses: [], classes: [], ...cached, status: { connected, usingFixtures: false, hint: null } };
}

export function preloadCanvas() {
  void fetchCanvas().catch(() => {});
}

supabase.auth.onAuthStateChange((event) => {
  if (event !== 'SIGNED_OUT') return;
  latest++;
  cached = null;
  inflight = null;
});
