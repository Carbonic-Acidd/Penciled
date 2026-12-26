import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../api/quick-add';
import { sweepAllBatches } from '../../server/quick-add/batches';
import { resetToken } from '../../server/tokens';
import { quickAddResultSchema, type QuickAddUndo } from '../../shared/quick-add';
import { unchangedSince, undoBatch, undoByDay, undoChanges } from '../../shared/quick-add-undo';
import { databaseUp, DEV_USER_ID, OTHER_USER_ID, ownerDb, signIn } from './helpers';

const TITLE = 'Batchy recital';

const call = (auth: string, text: string, requestId?: string) =>
  POST(new Request('http://localhost/api/quick-add', { method: 'POST', headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text, requestId }) }));

describe.skipIf(!databaseUp)('quick add batches: one Undo per sentence', () => {
  const service = ownerDb();
  const recitals = async () => (await service.from('events').select('id').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`)).data ?? [];
  const batch = async (id: string) => (await service.from('quick_add_batches').select('id, result').eq('id', id).maybeSingle()).data;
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
    const token = await resetToken(DEV_USER_ID, 'quick_add');
    const requestId = randomUUID();
    const first = await call(token, `${TITLE} tomorrow 3pm`, requestId);
    expect(first.status).toBe(200);
    const again = await call(token, `${TITLE} tomorrow 3pm`, requestId);
    expect(again.status).toBe(200);
    const [a, b] = [await first.json(), await again.json()];
    expect(b).toEqual(a);
    expect(await recitals()).toEqual([{ id: a.id }]);
  });

  it('different request ids are different sentences', async () => {
    const token = await resetToken(DEV_USER_ID, 'quick_add');
    await call(token, `${TITLE} tomorrow 3pm`, randomUUID());
    await call(token, `${TITLE} tomorrow 3pm`, randomUUID());
    expect(await recitals()).toHaveLength(2);
  });

  it('a late Undo leaves alone what was changed since', async () => {
    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const { data, error } = await service.from('events')
      .insert([`${TITLE} edited`, `${TITLE} kept`].map((title) => ({ user_id: DEV_USER_ID, title, starts_at: hourAgo, source: 'quick_add', updated_at: hourAgo })))
      .select('id, title');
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
    const token = await resetToken(DEV_USER_ID, 'quick_add');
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
    const token = await resetToken(DEV_USER_ID, 'quick_add');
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

  it('one day taken back leaves the other days to undo later, from any device', async () => {
    const token = await resetToken(DEV_USER_ID, 'quick_add');
    const added = quickAddResultSchema.parse(await (await call(token, `${TITLE} one tomorrow 3pm and add ${TITLE} two in 3 days at 3pm`)).json());
    const session = await signIn('dev@penciled.local');
    const [first, second] = undoByDay(added.undo);
    const saved = async () => (await session.from('quick_add_batches').select('result, undone_at').eq('id', added.undoId!).single()).data!;

    expect(await undoBatch(session, added, undefined, first.date)).toMatchObject({ message: '', failed: false });
    expect(await recitals()).toHaveLength(1);
    const left = quickAddResultSchema.parse((await saved()).result);
    expect(undoByDay(left.undo)).toEqual([second]);
    expect(left.skipped).toEqual([expect.stringMatching(/^Already undone: \w{3}, \w{3} \d+$/)]);
    expect(left.items.map((i) => i.date)).toEqual([second.date, first.date]);
    expect((await saved()).undone_at).toBeNull();

    expect(await undoBatch(session, left, undefined, second.date)).toEqual({ message: '', failed: false });
    expect(await recitals()).toEqual([]);
    expect((await saved()).undone_at).toEqual(expect.any(String));
  });

  it('another account can’t read or take back the batch', async () => {
    const token = await resetToken(DEV_USER_ID, 'quick_add');
    const body = await (await call(token, `${TITLE} tomorrow 3pm`)).json();
    const other = await signIn('other@penciled.local');
    expect((await other.from('quick_add_batches').select('id').eq('id', body.undoId)).data).toEqual([]);
    expect((await other.from('quick_add_batches').delete().eq('id', body.undoId).select('id')).data).toEqual([]);
    expect(await batch(body.undoId)).not.toBeNull();
  });

  it('clears the user’s batches older than a week on the next quick add', async () => {
    const { data: old, error } = await service.from('quick_add_batches')
      .insert({ user_id: DEV_USER_ID, result: {}, created_at: new Date(Date.now() - 8 * 86_400_000).toISOString() }).select('id').single();
    if (error) throw error;
    const token = await resetToken(DEV_USER_ID, 'quick_add');
    const body = await (await call(token, `${TITLE} tomorrow 3pm`)).json();
    expect(await batch(old.id)).toBeNull();
    expect(await batch(body.undoId)).not.toBeNull();
  });

  it('the daily job clears old batches for everyone, and keeps newer ones', async () => {
    const days = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    const { data } = await service.from('quick_add_batches')
      .insert([{ user_id: DEV_USER_ID, result: {}, created_at: days(8) }, { user_id: OTHER_USER_ID, result: {}, created_at: days(8) }, { user_id: DEV_USER_ID, result: {}, created_at: days(6) }])
      .select('id').throwOnError();
    await sweepAllBatches();
    const left = await Promise.all(data!.map(({ id }) => batch(id)));
    expect(left.map(Boolean)).toEqual([false, false, true]);
  });
});
