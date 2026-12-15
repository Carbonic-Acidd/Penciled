import { z } from 'zod';
import { authenticate } from '../server/auth.js';
import { syncCanvas } from '../server/canvas/sync.js';
import { handle, json, readJson } from '../server/http.js';
import { createServiceClient } from '../server/supabase.js';

const STALE_MS = 6 * 60 * 60 * 1000;

// POST { ifStale? } — "Sync now", or on app open with ifStale (skips if synced in the last 6 hours).
export const POST = handle(async (request) => {
  const { userId } = await authenticate(request);
  const { ifStale } = await readJson(request, z.object({ ifStale: z.boolean().optional() }));
  const service = createServiceClient();
  if (ifStale) {
    const { data } = await service.from('profiles').select('last_canvas_sync_at').eq('user_id', userId).single();
    if (data?.last_canvas_sync_at && Date.now() - Date.parse(data.last_canvas_sync_at) < STALE_MS) return json({ skipped: true });
  }
  return json(await syncCanvas(service, userId));
});
