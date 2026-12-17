import { decrypt } from '../crypto.js';
import { HttpError } from '../http.js';
import type { Db } from '../supabase.js';
import { fixtureFeed } from './client-fixture.js';

const FEED_PATH = /^\/feeds\/calendars\/user_[A-Za-z0-9]+\.ics$/;
const RELINK = 'copy it again from Canvas → Calendar → Calendar Feed and paste it in Settings → Canvas.';

/** Accepts only an https Canvas Calendar Feed link on a named host (the server fetches it, so no IPs or localhost). */
export function checkFeedUrl(raw: string): string {
  let url: URL | null = null;
  try {
    url = new URL(raw.trim());
  } catch { /* handled below */ }
  const host = url?.hostname ?? '';
  if (!url || url.protocol !== 'https:' || url.username || url.port || !FEED_PATH.test(url.pathname) || !host.includes('.') || /^[\d.]+$|^\[|localhost$/i.test(host)) {
    throw new HttpError(400, "That doesn't look like a Canvas Calendar Feed link. It should look like https://<school>.instructure.com/feeds/calendars/user_….ics");
  }
  return url.toString();
}

/** What Settings shows of a saved link: the school's host and the last 4 characters, never the whole secret. */
export function feedHint(url: string): string {
  const u = new URL(url);
  return `${u.host}/feeds/calendars/…${u.pathname.replace(/\.ics$/, '').slice(-4)}.ics`;
}

// shortcut: redirects are refused so a link can't bounce the server to another host; allow same-host redirects if a school needs them.
export async function fetchFeed(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(checkFeedUrl(url), { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, `Couldn't reach Canvas with that feed link. Check it, or ${RELINK}`);
  }
  if (res.status >= 400 && res.status < 500) throw new HttpError(400, `Canvas doesn't accept that feed link: ${RELINK}`); // Canvas answers 400 for an unknown feed
  if (!res.ok) throw new Error(`Canvas feed returned ${res.status}`);
  const text = await res.text();
  if (!text.startsWith('BEGIN:VCALENDAR')) throw new HttpError(400, `That link didn't return a calendar: ${RELINK}`);
  return text;
}

/**
 * The user's Canvas feed (ICS text): their saved feed link, built-in fixtures when
 * CANVAS_USE_FIXTURES=true (local dev), otherwise null (not connected).
 */
export async function getCanvasFeed(service: Db, userId: string): Promise<string | null> {
  const { data, error } = await service.from('user_secrets').select('canvas_feed_url_encrypted').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (data?.canvas_feed_url_encrypted) return fetchFeed(decrypt(data.canvas_feed_url_encrypted));
  if (process.env.CANVAS_USE_FIXTURES === 'true') return fixtureFeed();
  return null;
}
