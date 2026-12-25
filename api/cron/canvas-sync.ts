import { requireCronSecret } from '../../server/auth.js';
import { syncAllUsers } from '../../server/canvas/sync.js';
import { handle, json } from '../../server/http.js';
import { sweepBatches } from '../../server/quick-add/batches.js';
import { createServiceClient } from '../../server/supabase.js';

// Daily Vercel cron (vercel.json). Vercel sends Authorization: Bearer <CRON_SECRET>.
export const GET = handle(async (request) => {
  requireCronSecret(request);
  const service = createServiceClient();
  await sweepBatches(service);
  return json(await syncAllUsers(service));
});
