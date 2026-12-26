import { z } from 'zod';
import { authenticate } from '../server/auth.js';
import { checkFeedUrl, feedHint, fetchFeed, savedFeedUrl } from '../server/canvas/client.js';
import { encrypt } from '../server/crypto.js';
import { serverDb } from '../server/db.js';
import { handle, HttpError, json, readJson } from '../server/http.js';

// GET: is Canvas connected? Never returns the feed link (it works like a password), only a masked hint of it.
export const GET = handle(async (request) => {
  const { userId } = await authenticate(request);
  const { data, error } = await serverDb().from('user_secrets').select('canvas_feed_url_encrypted').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  const sealed = data?.canvas_feed_url_encrypted;
  let hint: string | null = null;
  try {
    if (sealed) hint = feedHint(savedFeedUrl(sealed));
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
  }
  return json({ connected: !!hint, hint, usingFixtures: !sealed && process.env.CANVAS_USE_FIXTURES === 'true' });
});

// POST { url } saves the Calendar Feed link (after checking Canvas serves it); { url: null } disconnects.
export const POST = handle(async (request) => {
  const { userId } = await authenticate(request);
  const { url } = await readJson(request, z.object({ url: z.string().max(500).nullable() }));
  let sealed: string | null = null;
  if (url !== null) {
    const clean = checkFeedUrl(url);
    await fetchFeed(clean);
    sealed = encrypt(clean);
  }
  const { error } = await serverDb().from('user_secrets').update({ canvas_feed_url_encrypted: sealed }).eq('user_id', userId);
  if (error) throw error;
  return json({ connected: !!sealed });
});
