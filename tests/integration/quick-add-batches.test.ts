import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../api/quick-add';
import { claimRequest } from '../../server/quick-add/batches';
import { createServiceClient } from '../../server/supabase';
import { resetToken } from '../../server/tokens';
import { quickAddResultSchema, UNCLEAR_MESSAGE, type QuickAddUndo } from '../../shared/quick-add';
import { unchangedSince, undoBatch, undoChanges } from '../../shared/quick-add-undo';
import { accessToken, DEV_USER_ID, signIn, supabaseUp } from './helpers';

const TITLE = 'Batchy recital';

const call = (auth: string, text: string, requestId?: string) =>
  POST(new Request('http://localhost/api/quick-add', { method: 'POST', headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text, requestId }) }));

describe.skipIf(!supabaseUp)('quick add batches: one Undo per sentence, and a retry never runs twice', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const recitals = async () => (await service.from('events').select('id').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`)).data ?? [];
  const batch = async (id: string) => (await service.from('quick_add_batches').select('id, request_id, result').eq('id', id).maybeSingle()).data;
  const clean = async () => {
    await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
    await service.from('quick_add_batches').delete().eq('user_id', DEV_USER_ID);
  };
  afterEach(async () => {
    vi.restoreAllMocks();
    await clean();
  });
  afterAll(clean);

  it('answers a retried request id with the first result and adds nothing more', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const requestId = randomUUID();
    const first = await call(token, `${TITLE} tomorrow 3pm`, requestId);
    expect(first.status).toBe(200);
    const again = await call(token, `${TITLE} tomorrow 3pm`, requestId);
    expect(again.status).toBe(200);
    const [a, b] = [await first.json(), await again.json()];
    expect(b).toEqual(a);
    expect(await recitals()).toEqual([{ id: a.id }]);
  });

  it('a retry that lands while the first is still working waits for it instead of running again', async () => {
    const session = await signIn('dev@penciled.local');
    const jwt = await accessToken(session);
    const requestId = randomUUID();
    const [first, second] = await Promise.all([call(jwt, `${TITLE} friday 4pm`, requestId), call(jwt, `${TITLE} friday 4pm`, requestId)]);
    expect([first.status, second.status]).toEqual([200, 200]);
    const [a, b] = [await first.json(), await second.json()];
    expect(b.id).toBe(a.id);
    expect(b.undoId).toBe(a.undoId);
    expect(await recitals()).toHaveLength(1);
  });

  it('different request ids are different sentences', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    await call(token, `${TITLE} tomorrow 3pm`, randomUUID());
    await call(token, `${TITLE} tomorrow 3pm`, randomUUID());
    expect(await recitals()).toHaveLength(2);
  });

  it('a sentence that fails gives its request id back, so a retry is read again', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const requestId = randomUUID();
    for (let i = 0; i < 2; i++) {
      const res = await call(token, 'blorp zing', requestId);
      expect(res.status).toBe(422);
      expect((await res.json()).error).toBe(UNCLEAR_MESSAGE);
    }
    expect((await service.from('quick_add_batches').select('id').eq('request_id', requestId)).data).toEqual([]);
  });

  it('a claim left by a request that died is taken over', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const requestId = randomUUID();
    const { error } = await service.from('quick_add_batches').insert({ user_id: DEV_USER_ID, request_id: requestId, created_at: new Date(Date.now() - 5 * 60_000).toISOString() });
    if (error) throw error;
    const res = await call(token, `${TITLE} tomorrow 3pm`, requestId);
    expect(res.status).toBe(200);
    expect(await recitals()).toHaveLength(1);
  });

  it('a retry that waited long for a stale claim leaves the takeover to a fresh request', async () => {
    const requestId = randomUUID();
    const { error } = await service.from('quick_add_batches').insert({ user_id: DEV_USER_ID, request_id: requestId, created_at: new Date(Date.now() - 65_000).toISOString() });
    if (error) throw error;
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = Date.now();
    vi.setSystemTime(start);
    const waiting = claimRequest(service, DEV_USER_ID, requestId);
    vi.setSystemTime(start + 20_000);
    await expect(waiting).rejects.toMatchObject({ status: 503 });
    vi.useRealTimers();
    expect(await recitals()).toEqual([]);
  });

  it('a claim whose first run had started writing is never run again', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const requestId = randomUUID();
    const long = new Date(Date.now() - 5 * 60_000).toISOString();
    const { error } = await service.from('quick_add_batches').insert({ user_id: DEV_USER_ID, request_id: requestId, created_at: long, started_at: long });
    if (error) throw error;
    const res = await call(token, `${TITLE} tomorrow 3pm`, requestId);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/may already be on your calendar/);
    expect(await recitals()).toEqual([]);
  });

  it('a late Undo leaves alone what was changed since', async () => {
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const { data, error } = await service.from('events')
      .insert([`${TITLE} kept`, `${TITLE} edited`].map((title) => ({ user_id: DEV_USER_ID, title, starts_at: hourAgo, source: 'quick_add', updated_at: hourAgo })))
      .select('id, title').order('title');
    if (error) throw error;
    const [edited, kept] = data;
    const undo: QuickAddUndo[] = [
      { undo: 'delete', table: 'events', id: kept.id },
      { undo: 'set', table: 'events', id: edited.id, values: { title: `${TITLE} before` } },
    ];
    const savedAt = new Date(Date.now() - 1_800_000).toISOString();
    const session = await signIn('dev@penciled.local');
    expect(await unchangedSince(session, undo, savedAt)).toEqual({ undo, changed: 0, error: null });
    await service.from('events').update({ location: 'Snell' }).eq('id', edited.id);
    expect(await unchangedSince(session, undo, savedAt)).toEqual({ undo: [undo[0]], changed: 1, error: null });
  });

  it('a quick add from the Shortcut pushes a link that undoes it in the app', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const body = await (await call(token, `${TITLE} tomorrow 3pm`)).json();
    expect(body.undoId).toEqual(expect.any(String));
    const pushed = log.mock.calls.map(([line]) => String(line)).find((line) => line.startsWith(`[push] to ${DEV_USER_ID}`));
    expect(pushed).toContain(`/?view=day&date=${body.date}&undo=${body.undoId}`);

    const session = await signIn('dev@penciled.local');
    const { data } = await session.from('quick_add_batches').select('result').eq('id', body.undoId).single();
    const stored = quickAddResultSchema.parse(data!.result);
    expect(stored).toEqual(body);
    expect(await undoChanges(session, stored.undo)).toBeNull();
    expect(await recitals()).toEqual([]);
  });

  it('an Undo runs once, and only counts once it worked', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const added = quickAddResultSchema.parse(await (await call(token, `${TITLE} tomorrow 3pm`)).json());
    const session = await signIn('dev@penciled.local');
    const undoneAt = async () => (await service.from('quick_add_batches').select('undone_at').eq('id', added.undoId!).single()).data?.undone_at;

    const broken = { ...added, undo: [...added.undo, { undo: 'set' as const, table: 'events' as const, id: added.id, values: { duration_minutes: -5 } }] };
    expect(await undoBatch(session, broken)).toMatchObject({ failed: true });
    expect(await undoneAt()).toBeNull();

    await service.from('events').insert({ id: added.id, user_id: DEV_USER_ID, title: `${TITLE} again`, starts_at: new Date().toISOString(), source: 'quick_add' });
    expect(await undoBatch(session, added)).toEqual({ message: '', failed: false });
    expect(await undoneAt()).toEqual(expect.any(String));
    expect(await recitals()).toEqual([]);
    expect(await undoBatch(session, added)).toEqual({ message: 'That was already undone.', failed: false });
  });

  it('another account can’t read or take back the batch', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const body = await (await call(token, `${TITLE} tomorrow 3pm`)).json();
    const other = await signIn('other@penciled.local');
    expect((await other.from('quick_add_batches').select('id').eq('id', body.undoId)).data).toEqual([]);
    expect((await other.from('quick_add_batches').delete().eq('id', body.undoId).select('id')).data).toEqual([]);
    expect(await batch(body.undoId)).not.toBeNull();
  });

  it('a retry still waiting on the first after the wait gets a retryable answer', async () => {
    const requestId = randomUUID();
    const { error } = await service.from('quick_add_batches').insert({ user_id: DEV_USER_ID, request_id: requestId });
    if (error) throw error;
    await expect(claimRequest(service, DEV_USER_ID, requestId, { waitMs: 0 })).rejects.toMatchObject({ status: 503 });
  });

  it('a sentence resent days later is still answered with its first result', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const requestId = randomUUID();
    const first = await (await call(token, `${TITLE} tomorrow 3pm`, requestId)).json();
    await service.from('quick_add_batches').update({ created_at: new Date(Date.now() - 3 * 86_400_000).toISOString() }).eq('id', first.undoId);
    await call(token, `${TITLE} friday 4pm`);
    const again = await (await call(token, `${TITLE} tomorrow 3pm`, requestId)).json();
    expect(again).toEqual(first);
    expect(await recitals()).toHaveLength(2);
  });

  it('clears the user’s batches older than a week on the next quick add', async () => {
    const { data: old, error } = await service.from('quick_add_batches')
      .insert({ user_id: DEV_USER_ID, result: {}, created_at: new Date(Date.now() - 8 * 86_400_000).toISOString() }).select('id').single();
    if (error) throw error;
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const body = await (await call(token, `${TITLE} tomorrow 3pm`)).json();
    expect(await batch(old.id)).toBeNull();
    expect(await batch(body.undoId)).toMatchObject({ request_id: null });
  });
});
