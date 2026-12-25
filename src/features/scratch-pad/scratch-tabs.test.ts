import { beforeEach, expect, it, vi } from 'vitest';
import type { ScratchTab } from './scratch-tabs';
import { addTab, editTab, flushTabs, removeTab, tabsFor } from './scratch-tabs';

type Row = Partial<ScratchTab> & { user_id: string; id: string };
const db = vi.hoisted(() => ({
  cache: new Map<string, unknown>(),
  sent: [] as unknown[],
  online: true,
  fail: false,
  hold: null as Promise<void> | null,
}));

vi.mock('../../lib/cache', () => ({
  read: (key: string) => ({ data: db.cache.get(key) }),
  setCached: (key: string, update: (old: unknown) => unknown) => void db.cache.set(key, update(db.cache.get(key))),
  useCached: () => ({}),
}));
vi.mock('../../lib/online', () => ({ isOnline: () => db.online }));
vi.mock('../../lib/supabase', () => {
  const answer = async (request: unknown) => {
    const hold = db.hold;
    db.hold = null;
    await hold;
    if (db.fail) return { error: new Error('boom') };
    db.sent.push(request);
    return { error: null };
  };
  return {
    supabase: {
      from: () => ({
        upsert: (row: Row) => answer(row),
        delete: () => ({ match: (row: Row) => answer({ deleted: row.id }) }),
      }),
    },
  };
});

const tab = (id: string, more: Partial<ScratchTab> = {}): ScratchTab => ({
  user_id: 'user-a', id, name: id, color: null, body: '', created_at: '2026-01-01T00:00:00+00:00', ...more,
});
const profile = (user_id: string, scratch_pad = '') => ({ user_id, scratch_pad, created_at: '2025-01-01T00:00:00+00:00' });
const saved = (user = 'user-a') => db.cache.get(`scratch-tabs:${user}`) as ScratchTab[];
const view = (user = 'user-a', note = '') => tabsFor(profile(user, note), saved(user));
const tick = () => new Promise((r) => setTimeout(r, 0));
let release = () => {};
const holdNext = () => void (db.hold = new Promise<void>((r) => (release = r)));

beforeEach(async () => {
  Object.assign(db, { online: true, fail: false, hold: null });
  for (const user of ['user-a', 'user-b']) {
    db.cache.set(`scratch-tabs:${user}`, []);
    await flushTabs(user);
  }
  db.sent = [];
  db.cache.clear();
  db.cache.set('scratch-tabs:user-a', [tab('home'), tab('work', { created_at: '2026-01-02T00:00:00+00:00' })]);
});

it('shows the old single note as the first tab until tabs are saved, and saves it whole on its first edit', async () => {
  db.cache.set('scratch-tabs:user-a', []);
  const { tabs } = view('user-a', 'Ask about the lab.');
  expect(tabs).toMatchObject([{ id: 'user-a', name: 'Notes', body: 'Ask about the lab.' }]);
  editTab(tabs[0], { color: '#fcd056' });
  await flushTabs('user-a');
  expect(db.sent).toMatchObject([{ user_id: 'user-a', id: 'user-a', name: 'Notes', color: '#fcd056', body: 'Ask about the lab.' }]);
});

it('adding a second tab saves the old note as the first one, so it stays in the list', async () => {
  db.cache.set('scratch-tabs:user-a', []);
  const added = addTab(view('user-a', 'Old note').tabs);
  await flushTabs('user-a');
  expect(view('user-a', 'Old note').tabs.map((t) => [t.name, t.body])).toEqual([['Notes', 'Old note'], ['Note 2', '']]);
  expect(saved().map((t) => t.id)).toEqual(['user-a', added.id]);
});

it('a new tab goes last even when this device’s clock is behind, with a name no other tab has', () => {
  const tabs = [tab('home'), tab('Note 3', { created_at: '2999-01-01T00:00:00+00:00' })];
  db.cache.set('scratch-tabs:user-a', tabs);
  const added = addTab(tabs);
  expect(added.name).toBe('Note 4');
  expect(view().tabs.map((t) => t.id)).toEqual(['home', 'Note 3', added.id]);
});

it('sends only what changed, so typing here never reverts a rename made on another device', async () => {
  editTab(tab('home'), { body: 'milk' });
  await flushTabs('user-a');
  expect(db.sent).toEqual([{ user_id: 'user-a', id: 'home', body: 'milk' }]);
});

it('a tab deleted on another device comes back whole if it’s still being typed in here', async () => {
  editTab(tab('home', { name: 'Groceries' }), { body: 'milk' });
  db.cache.set('scratch-tabs:user-a', [tab('work')]);
  await flushTabs('user-a');
  expect(db.sent).toMatchObject([{ id: 'home', name: 'Groceries', body: 'milk' }]);
});

it('saves one at a time, so a slow earlier save never lands after a newer one', async () => {
  holdNext();
  editTab(tab('home'), { body: 'Buy' });
  const first = flushTabs('user-a');
  await tick();
  editTab(tab('home'), { body: 'Buy milk' });
  const second = flushTabs('user-a');
  await tick();
  expect(view().tabs[0].body).toBe('Buy milk');
  release();
  await Promise.all([first, second]);
  expect(db.sent).toMatchObject([{ body: 'Buy' }, { body: 'Buy milk' }]);
  expect(view().status).toBe('saved');
});

it('a failed save keeps the text, says so, and goes out with the next save', async () => {
  db.fail = true;
  editTab(tab('home'), { body: 'Buy eggs' });
  await flushTabs('user-a');
  expect(view()).toMatchObject({ status: 'failed', tabs: [{ body: 'Buy eggs' }, {}] });
  db.fail = false;
  editTab(tab('work'), { body: 'Email Sam' });
  expect(view().status).toBe('saving');
  await flushTabs('user-a');
  expect(db.sent).toMatchObject([{ id: 'home', body: 'Buy eggs' }, { id: 'work', body: 'Email Sam' }]);
  expect(view().status).toBe('saved');
});

it('a save still waiting when someone else signs in is never sent or shown for them, and is kept for its owner', async () => {
  holdNext();
  editTab(tab('home'), { body: 'Buy' });
  const first = flushTabs('user-a');
  await tick();
  editTab(tab('home'), { body: 'Buy milk' });
  const second = flushTabs('user-a');
  db.cache.clear();
  db.cache.set('scratch-tabs:user-b', [tab('theirs', { user_id: 'user-b' })]);
  release();
  await Promise.all([first, second]);
  editTab(tab('theirs', { user_id: 'user-b' }), { body: 'B’s note' });
  await flushTabs('user-b');
  expect(db.sent).toMatchObject([{ user_id: 'user-a', body: 'Buy' }, { user_id: 'user-b', body: 'B’s note' }]);
  expect(view('user-b')).toMatchObject({ status: 'saved', tabs: [{ body: 'B’s note' }] });
  expect(saved('user-a')).toBeUndefined();
  db.cache.set('scratch-tabs:user-a', [tab('home', { body: 'Buy' })]);
  expect(view('user-a')).toMatchObject({ status: 'failed', tabs: [{ body: 'Buy milk' }] });
});

it('a deleted tab leaves at once, and undo puts it back where it was with its text', async () => {
  const home = tab('home', { body: 'milk', color: '#f09a92' });
  removeTab(home);
  expect(view().tabs.map((t) => t.id)).toEqual(['work']);
  await flushTabs('user-a');
  expect(db.sent).toEqual([{ deleted: 'home' }]);
  editTab(home, {});
  await flushTabs('user-a');
  expect(view().tabs).toMatchObject([{ id: 'home', body: 'milk', color: '#f09a92' }, { id: 'work' }]);
  expect(db.sent[1]).toMatchObject({ id: 'home', body: 'milk', color: '#f09a92' });
});

it('undoing a delete that is still on its way brings the tab back', async () => {
  holdNext();
  removeTab(tab('home', { body: 'milk' }));
  await tick();
  editTab(tab('home', { body: 'milk' }), {});
  release();
  await flushTabs('user-a');
  expect(saved().map((t) => t.id).sort()).toEqual(['home', 'work']);
});

it('offline, nothing is sent and the change waits as not saved', async () => {
  db.online = false;
  editTab(tab('home'), { body: 'Buy' });
  await flushTabs('user-a');
  expect(db.sent).toEqual([]);
  expect(view().status).toBe('failed');
});
