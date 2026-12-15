import { z } from 'zod';
import { authenticate } from '../server/auth.js';
import { httpClient } from '../server/canvas/client-http.js';
import { encrypt } from '../server/crypto.js';
import { handle, HttpError, json, readJson } from '../server/http.js';
import { createServiceClient } from '../server/supabase.js';

// GET: is Canvas connected? (never returns the token)
export const GET = handle(async (request) => {
  const { userId } = await authenticate(request);
  const { data } = await createServiceClient().from('user_secrets').select('canvas_token_encrypted').eq('user_id', userId).maybeSingle();
  return json({ connected: !!data?.canvas_token_encrypted, usingFixtures: !data?.canvas_token_encrypted && process.env.CANVAS_USE_FIXTURES === 'true' });
});

// POST { baseUrl, token } saves (after checking it works); { token: null } disconnects.
export const POST = handle(async (request) => {
  const { userId } = await authenticate(request);
  const body = await readJson(request, z.object({
    baseUrl: z.url({ protocol: /^https$/ }).optional(),
    token: z.string().trim().min(10).max(500).nullable(),
  }));
  const service = createServiceClient();
  if (body.baseUrl) await service.from('profiles').update({ canvas_base_url: body.baseUrl.replace(/\/+$/, '') }).eq('user_id', userId);
  if (body.token === null) {
    await service.from('user_secrets').update({ canvas_token_encrypted: null }).eq('user_id', userId);
    return json({ connected: false });
  }
  const { data: profile } = await service.from('profiles').select('canvas_base_url').eq('user_id', userId).single();
  try {
    await httpClient(profile!.canvas_base_url, body.token).listCourses();
  } catch (err) {
    throw new HttpError(400, `Canvas didn't accept that token: ${(err as Error).message}`);
  }
  const { error } = await service.from('user_secrets').update({ canvas_token_encrypted: encrypt(body.token) }).eq('user_id', userId);
  if (error) throw error;
  return json({ connected: true });
});
