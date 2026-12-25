import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GET as feedGet, POST as feedPost } from '../../api/canvas-feed';
import { POST as syncPost } from '../../api/canvas-sync';
import { GET as cronGet } from '../../api/cron/canvas-sync';
import { GET as healthGet } from '../../api/health';
import { POST as reviewPost } from '../../api/review';
import { POST as draftPost } from '../../api/syllabus-draft';
import { syncAllUsers } from '../../server/canvas/sync';
import { decrypt, encrypt } from '../../server/crypto';
import { decideReviews } from '../../server/review/apply';
import { createServiceClient, type Db } from '../../server/supabase';
import { accessToken, DEV_USER_ID, OTHER_USER_ID, signIn, supabaseUp } from './helpers';

vi.mock('../../server/canvas/client', async (actual) => ({ ...(await actual<object>()), fetchFeed: vi.fn(async () => 'BEGIN:VCALENDAR') }));
vi.mock('../../server/canvas/sync', async (actual) => ({ ...(await actual<object>()), syncAllUsers: vi.fn(async () => ({ users: 3, failed: 0 })) }));

type Handler = (request: Request) => Promise<Response> | Response;
const call = (fn: Handler, auth?: string, body?: unknown) =>
  fn(new Request('http://localhost/api/x', {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(auth && { Authorization: `Bearer ${auth}` }), 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }));

describe('GET /api/cron/canvas-sync and /api/health', () => {
  const saved = process.env.CRON_SECRET;
  afterEach(() => {
    if (saved === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = saved;
    vi.unstubAllEnvs();
  });

  it('the cron refuses every caller when CRON_SECRET is unset', async () => {
    delete process.env.CRON_SECRET;
    expect((await call(cronGet)).status).toBe(401);
    expect((await call(cronGet, 'undefined')).status).toBe(401);
  });

  it('the cron refuses a missing or wrong secret', async () => {
    process.env.CRON_SECRET = 'cron-test-secret';
    expect((await call(cronGet)).status).toBe(401);
    expect((await call(cronGet, 'cron-test-secreT')).status).toBe(401);
    expect((await call(cronGet, 'cron-test-secret-longer')).status).toBe(401);
  });

  it('the cron syncs every user with the right secret', async () => {
    vi.mocked(syncAllUsers).mockClear();
    vi.stubEnv('SUPABASE_URL', 'http://127.0.0.1:54321');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'x');
    process.env.CRON_SECRET = 'cron-test-secret';
    const res = await call(cronGet, 'cron-test-secret');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ users: 3, failed: 0 });
    expect(syncAllUsers).toHaveBeenCalledTimes(1);
  });

  it('health answers ok', async () => {
    expect(await healthGet().json()).toEqual({ ok: true });
  });
});

describe.skipIf(!supabaseUp)('session endpoints: Canvas feed, sync, review and syllabus draft', () => {
  let service: Db;
  let dev: string;
  let other: string;
  let before: { feed: string | null; syncedAt: string | null };
  const reviewIds: string[] = [];

  beforeAll(async () => {
    service = createServiceClient();
    dev = await accessToken(await signIn('dev@penciled.local'));
    other = await accessToken(await signIn('other@penciled.local'));
    const [secrets, profile] = await Promise.all([
      service.from('user_secrets').select('canvas_feed_url_encrypted').eq('user_id', DEV_USER_ID).single(),
      service.from('profiles').select('last_canvas_sync_at').eq('user_id', DEV_USER_ID).single(),
    ]);
    before = { feed: secrets.data!.canvas_feed_url_encrypted, syncedAt: profile.data!.last_canvas_sync_at };
  });

  afterAll(async () => {
    if (!before) return;
    await service.from('user_secrets').update({ canvas_feed_url_encrypted: before.feed }).eq('user_id', DEV_USER_ID);
    await service.from('profiles').update({ last_canvas_sync_at: before.syncedAt }).eq('user_id', DEV_USER_ID);
    if (reviewIds.length) await service.from('review_items').delete().in('id', reviewIds);
  });

  it('every one refuses a request without a session, or with a non-JWT key', async () => {
    for (const [fn, body] of [[feedGet, undefined], [feedPost, { url: null }], [syncPost, {}], [reviewPost, { action: 'reject', ids: [DEV_USER_ID] }], [draftPost, { path: 'x/drafts/a.pdf', semesterId: DEV_USER_ID }]] as const) {
      expect((await call(fn, undefined, body)).status).toBe(401);
      expect((await call(fn, 'not-a-session', body)).status).toBe(401);
    }
  });

  it('Canvas feed: GET shows a masked hint, never the saved link, and only to its owner', async () => {
    const link = 'https://school.instructure.com/feeds/calendars/user_SecretPart9876WXYZ.ics';
    await service.from('user_secrets').update({ canvas_feed_url_encrypted: encrypt(link) }).eq('user_id', DEV_USER_ID);
    const res = await call(feedGet, dev);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ connected: true, hint: 'school.instructure.com/feeds/calendars/…WXYZ.ics' });
    expect(text).not.toContain('SecretPart');
    expect(await (await call(feedGet, other)).json()).toMatchObject({ connected: false, hint: null });
  });

  it('Canvas feed: a saved link is stored encrypted, and GET never returns it', async () => {
    const link = 'https://school.instructure.com/feeds/calendars/user_AtRest1234QRST.ics';
    expect(await (await call(feedPost, dev, { url: link })).json()).toEqual({ connected: true });
    const { data } = await service.from('user_secrets').select('canvas_feed_url_encrypted').eq('user_id', DEV_USER_ID).single();
    const sealed = data!.canvas_feed_url_encrypted!;
    expect(sealed).not.toContain('AtRest1234');
    expect(decrypt(sealed)).toBe(link);
    const text = await (await call(feedGet, dev)).text();
    expect(JSON.parse(text)).toEqual({ connected: true, hint: 'school.instructure.com/feeds/calendars/…QRST.ics', usingFixtures: false });
    expect(text).not.toContain('AtRest1234');
  });

  it('Canvas feed: a saved link that can no longer be read shows as not connected, and sync asks for it again', async () => {
    await service.from('user_secrets').update({ canvas_feed_url_encrypted: 'not-a-ciphertext' }).eq('user_id', DEV_USER_ID);
    expect(await (await call(feedGet, dev)).json()).toMatchObject({ connected: false, hint: null });
    const res = await call(syncPost, dev, {});
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('paste it in Settings');
  });

  it('Canvas feed: a link that is not a Canvas feed is refused and nothing changes; null disconnects', async () => {
    const sealed = encrypt('https://school.instructure.com/feeds/calendars/user_abc.ics');
    await service.from('user_secrets').update({ canvas_feed_url_encrypted: sealed }).eq('user_id', DEV_USER_ID);
    for (const url of ['http://school.instructure.com/feeds/calendars/user_abc.ics', 'https://127.0.0.1/feeds/calendars/user_abc.ics', 'https://localhost/feeds/calendars/user_abc.ics', 'https://school.instructure.com/courses/1']) {
      expect((await call(feedPost, dev, { url })).status).toBe(400);
    }
    const kept = await service.from('user_secrets').select('canvas_feed_url_encrypted').eq('user_id', DEV_USER_ID).single();
    expect(kept.data!.canvas_feed_url_encrypted).toBe(sealed);

    expect(await (await call(feedPost, dev, { url: null })).json()).toEqual({ connected: false });
    const gone = await service.from('user_secrets').select('canvas_feed_url_encrypted').eq('user_id', DEV_USER_ID).single();
    expect(gone.data!.canvas_feed_url_encrypted).toBeNull();
  });

  it('Canvas sync on app open is skipped within 6 hours of the last sync', async () => {
    await service.from('profiles').update({ last_canvas_sync_at: new Date(Date.now() - 5 * 3600_000).toISOString() }).eq('user_id', DEV_USER_ID);
    expect(await (await call(syncPost, dev, { ifStale: true })).json()).toEqual({ skipped: true });
  });

  it('review: B cannot approve, reject or undo A’s review items', async () => {
    const { data } = await service.from('review_items').insert([
      { user_id: DEV_USER_ID, source: 'canvas', kind: 'coursework_new', payload: { title: 'API pending' }, status: 'pending' },
      { user_id: DEV_USER_ID, source: 'canvas', kind: 'coursework_new', payload: { title: 'API rejected' }, status: 'rejected' },
    ]).select('id, status');
    if (!data) throw new Error('review items not created');
    reviewIds.push(...data.map((r) => r.id));
    for (const action of ['approve', 'reject', 'undo'] as const) {
      expect(await (await call(reviewPost, other, { action, ids: reviewIds })).json()).toEqual({ approved: 0, rejected: 0, undone: 0, failed: [] });
      expect(await decideReviews(service, OTHER_USER_ID, action, reviewIds)).toEqual({ approved: 0, rejected: 0, undone: 0, failed: [] });
    }
    const after = await service.from('review_items').select('id, status').in('id', reviewIds);
    expect(new Map(after.data!.map((r) => [r.id, r.status]))).toEqual(new Map(data.map((r) => [r.id, r.status])));
  });

  it('syllabus draft: refuses a file outside the caller’s drafts folder', async () => {
    for (const path of [`${OTHER_USER_ID}/drafts/a.pdf`, `${DEV_USER_ID}/class/a.pdf`, `${DEV_USER_ID}/draftsx/a.pdf`]) {
      const res = await call(draftPost, dev, { path, semesterId: DEV_USER_ID });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'File is not in your drafts folder' });
    }
  });
});
