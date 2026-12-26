import { timingSafeEqual } from 'node:crypto';
import { syncAllUsers } from '../../server/canvas/sync.js';
import { errorResponse, handle, json } from '../../server/http.js';
import { sweepAllBatches } from '../../server/quick-add/batches.js';

// Daily Vercel cron (vercel.json). Vercel sends Authorization: Bearer <CRON_SECRET>.
export const GET = handle(async (request) => {
  const secret = process.env.CRON_SECRET ?? '';
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== expected.length || !timingSafeEqual(given, expected)) return errorResponse(401, 'Unauthorized');
  await sweepAllBatches();
  return json(await syncAllUsers());
});
