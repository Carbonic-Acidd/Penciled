import { z } from 'zod';
import { authenticate } from '../server/auth.js';
import { handle, json, readJson } from '../server/http.js';
import { createServiceClient } from '../server/supabase.js';
import { resetToken, tokenStatus } from '../server/tokens.js';

// GET (session only): whether each token exists, and when the quick-add key was made and last used. Never a token or hash.
export const GET = handle(async (request) => {
  const { userId } = await authenticate(request);
  return json(await tokenStatus(createServiceClient(), userId));
});

// POST { purpose } (session only): issue a new token for that purpose. Shown once; the old one stops working.
export const POST = handle(async (request) => {
  const { userId } = await authenticate(request);
  const { purpose } = await readJson(request, z.object({ purpose: z.enum(['quick_add', 'ics']) }));
  const token = await resetToken(createServiceClient(), userId, purpose);
  const origin = process.env.APP_URL || new URL(request.url).origin;
  const url = purpose === 'ics' ? `${origin}/api/ics?token=${token}` : `${origin}/api/quick-add`;
  return json({ token, url });
});
