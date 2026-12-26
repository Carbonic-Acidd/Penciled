import { lookup } from 'node:dns/promises';
import { BlockList } from 'node:net';
import { decrypt, key } from '../crypto.js';
import { serverDb } from '../db.js';
import { HttpError } from '../http.js';
import { fixtureFeed } from './client-fixture.js';

const FEED_PATH = /^\/feeds\/calendars\/user_[A-Za-z0-9]+\.ics$/;
const RELINK = 'copy it again from Canvas → Calendar → Calendar Feed and paste it in Settings → Canvas.';
const MAX_FEED_BYTES = 5 * 1024 * 1024;
const PRIVATE = new BlockList();
for (const cidr of ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16', '198.18.0.0/15', '224.0.0.0/4', '240.0.0.0/4', '::/127', '64:ff9b::/96', '2002::/16', 'fc00::/7', 'fe80::/10', 'fec0::/10']) {
  const [net, bits] = cidr.split('/');
  PRIVATE.addSubnet(net, Number(bits), net.includes(':') ? 'ipv6' : 'ipv4');
}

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

function unreachable(err: unknown): never {
  if (err instanceof HttpError) throw err;
  throw new HttpError(400, `Couldn't reach Canvas with that feed link. Check it, or ${RELINK}`);
}

// shortcut: redirects are refused so a link can't bounce the server to another host; allow same-host redirects if a school needs them.
export async function fetchFeed(url: string): Promise<string> {
  const clean = checkFeedUrl(url);
  let res: Response;
  try {
    const addresses = await lookup(new URL(clean).hostname, { all: true });
    if (addresses.some((a) => PRIVATE.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'))) throw new HttpError(400, `That link doesn't lead to Canvas: ${RELINK}`);
    res = await fetch(clean, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    unreachable(err);
  }
  if (res.status >= 400 && res.status < 500) throw new HttpError(400, `Canvas doesn't accept that feed link: ${RELINK}`); // Canvas answers 400 for an unknown feed
  if (!res.ok) throw new Error(`Canvas feed returned ${res.status}`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of res.body ?? []) {
      if ((size += chunk.length) > MAX_FEED_BYTES) throw new HttpError(400, 'That Canvas calendar is too big to read (over 5 MB).');
      chunks.push(chunk);
    }
  } catch (err) {
    unreachable(err);
  }
  const text = new TextDecoder().decode(Buffer.concat(chunks));
  if (!text.startsWith('BEGIN:VCALENDAR')) throw new HttpError(400, `That link didn't return a calendar: ${RELINK}`);
  return text;
}

export function savedFeedUrl(sealed: string): string {
  key();
  try {
    return decrypt(sealed);
  } catch {
    throw new HttpError(400, `Penciled can't read your saved Canvas link anymore: ${RELINK}`);
  }
}

/**
 * The user's Canvas feed (ICS text): their saved feed link, built-in fixtures when
 * CANVAS_USE_FIXTURES=true (local dev), otherwise null (not connected).
 */
export async function getCanvasFeed(userId: string, secrets = serverDb()): Promise<string | null> {
  const { data, error } = await secrets.from('user_secrets').select('canvas_feed_url_encrypted').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (data?.canvas_feed_url_encrypted) return fetchFeed(savedFeedUrl(data.canvas_feed_url_encrypted));
  if (process.env.CANVAS_USE_FIXTURES === 'true') return fixtureFeed();
  return null;
}
