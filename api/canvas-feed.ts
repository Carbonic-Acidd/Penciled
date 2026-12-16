import { z } from 'zod';
import { authenticate } from '../server/auth.js';
import { checkFeedUrl, fetchFeed } from '../server/canvas/client.js';
import { encrypt } from '../server/crypto.js';
import { handle, json, readJson } from '../server/http.js';
import { createServiceClient } from '../server/supabase.js';

// GET: is Canvas connected? (never returns the feed link: it works like a password)
export const GET = handle(async (request) => {
  const { userId } = await authenticate(request);
  const { data, error } = await createServiceClient().from('user_secrets').select('canvas_feed_url_encrypted').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  const connected = !!data?.canvas_feed_url_encrypted;
  return json({ connected, usingFixtures: !connected && process.env.CANVAS_USE_FIXTURES === 'true' });
});

// POST { url } saves the Calendar Feed link (after checking Canvas serves it); { url: null } disconnects.
export const POST = handle(async (request) => {
  const { userId } = await authenticate(request);
  const { url } = await readJson(request, z.object({ url: z.string().max(500).nullable() }));
  const service = createServiceClient();
  let sealed: string | null = null;
  if (url !== null) {
    const clean = checkFeedUrl(url);
    await fetchFeed(clean);
    sealed = encrypt(clean);
  }
  const { error } = await service.from('user_secrets').update({ canvas_feed_url_encrypted: sealed }).eq('user_id', userId);
  if (error) throw error;
  return json({ connected: !!sealed });
});
