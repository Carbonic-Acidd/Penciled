import { beforeEach, expect, it, vi } from 'vitest';
import type { ScratchTab } from './scratch-tabs';
import { addTab, editTab, flushTabs, moveTab, removeTab, tabsFor } from './scratch-tabs';

type Row = Partial<ScratchTab> & { user_id: string; id: string };
const db = vi.hoisted(() => ({
  cache: new Map<string, unknown>(),
  rows: [] as { user_id: string; id: string }[],
  sent: [] as unknown[],
  reads: 0,
  oldNotes: {} as Record<string, string>,
  online: true,
  fail: (_request: { id: string }): boolean => false,
  hold: null as Promise<void> | null,
  beforeUpsert: () => {},
  beforeUpdate: () => {},
}));

vi.mock('../../lib/cache', () => ({
  read: (key: string) => ({ data: db.cache.get(key) }),
  setCached: (key: string, update: (old: unknown) => unknown) => void db.cache.set(key, update(db.cache.get(key))),
  revalidate: async (key: string) => void db.cache.set(key, db.rows.filter((r) => key.endsWith(r.user_id))),
  useCached: () => ({}),
}));
vi.mock('../../lib/online', () => ({ isOnline: () => db.online, onBackOnline: () => {} }));
vi.mock('../../lib/use-profile', () => ({
  updateProfile: async ({ scratch_pad }: { scratch_pad: string }, userId: string) => void (db.oldNotes[userId] = scratch_pad),
}));
vi.mock('../../lib/supabase', () => {
  const version = (r: Row) => JSON.stringify(r);
  const same = (a: Row, b: Row & { updated_at?: string }) => a.user_id === b.user_id && a.id === b.id && (b.updated_at ?? version(a)) === version(a);
  const answer = async (request: Row, run: () => Row[]) => {
    const hold = db.hold;
    db.hold = null;
    await hold;
    if (db.fail(request)) return { data: null, error: new Error('boom') };
    const data = run();
    if (data.length) db.sent.push(request);
    return { data: data.map((r) => ({ ...r, updated_at: version(r) })), error: null };
  };
  return {
    supabase: {
      from: () => ({
        select: () => ({
          match: (key: Row) => ({
            maybeSingle: async () => {
              db.reads++;
              const hold = db.hold;
              db.hold = null;
              await hold;
              if (db.fail(key)) return { data: null, error: new Error('boom') };
              const row = db.rows.find((r) => same(r, key));
              return { data: row ? { ...row, updated_at: version(row) } : null, error: null };
            },
          }),
        }),
        insert: (row: Row) => answer(row, () => ((db.rows = [...db.rows, row]), [row])),
        update: (changes: Partial<ScratchTab>) => ({
          match: (key: Row) => ({
            select: () => answer({ user_id: key.user_id, id: key.id, ...changes }, () => {
              db.beforeUpdate();
              const old = db.rows.find((r) => same(r, key));
              if (!old) return [];
              const updated = { ...old, ...changes };
              db.rows = db.rows.map((r) => (r === old ? updated : r));
              return [updated];
            }),
          }),
        }),
        upsert: (row: Row, { ignoreDuplicates }: { ignoreDuplicates: boolean }) => ({
          select: () => answer(row, () => {
            if (!ignoreDuplicates) throw new Error('would overwrite a row this device has not seen');
            db.beforeUpsert();
            if (db.rows.some((r) => same(r, row))) return [];
            db.rows = [...db.rows, row];
            return [row];
          }),
        }),
        delete: () => ({
          match: (key: Row) => answer(key, () => {
            db.rows = db.rows.filter((r) => !same(r, key));
            return [key];
          }),
        }),
      }),
    },
  };
});

const tab = (id: string, more: Partial<ScratchTab> = {}): ScratchTab => ({
  user_id: 'user-a', id, name: id, color: null, body: '', created_at: '2026-01-01T00:00:00+00:00', position: null, ...more,
});
const profile = (user_id: string, scratch_pad = '') => ({ user_id, scratch_pad, created_at: '2025-01-01T00:00:00+00:00' });
const onServer = (...tabs: ScratchTab[]) => void (db.rows = tabs);
const cached = (user: string, ...tabs: ScratchTab[]) => void db.cache.set(`scratch-tabs:${user}`, tabs);
const both = (user: string, ...tabs: ScratchTab[]) => (onServer(...tabs), cached(user, ...tabs));
const saved = (user = 'user-a') => db.cache.get(`scratch-tabs:${user}`) as ScratchTab[];
const view = (user = 'user-a', note = '') => tabsFor(profile(user, note), saved(user));
const tick = () => new Promise((r) => setTimeout(r, 0));
let release = () => {};
const holdNext = () => void (db.hold = new Promise<void>((r) => (release = r)));

beforeEach(async () => {
  Object.assign(db, { online: true, fail: () => false, hold: null, rows: [], oldNotes: {}, beforeUpsert: () => {}, beforeUpdate: () => {} });
  for (const user of ['user-a', 'user-b']) {
    db.cache.set(`scratch-tabs:${user}`, []);
    await flushTabs(user);
  }
  db.sent = [];
  db.cache.clear();
  both('user-a', tab('home'), tab('work', { created_at: '2026-01-02T00:00:00+00:00' }));
});

it('shows the old single note as the first tab until tabs are saved, and saves it whole on its first edit', async () => {
  both('user-a');
  const { tabs } = view('user-a', 'Ask about the lab.');
  expect(tabs).toMatchObject([{ id: 'user-a', name: 'Notes', body: 'Ask about the lab.' }]);
  editTab(tabs[0], { color: '#fcd056' });
  await flushTabs('user-a');
  expect(db.sent).toMatchObject([{ user_id: 'user-a', id: 'user-a', name: 'Notes', color: '#fcd056', body: 'Ask about the lab.' }]);
});

it('adding a second tab saves the old note as the first one, so it stays in the list', async () => {
  both('user-a');
  const added = addTab(view('user-a', 'Old note').tabs);
  await flushTabs('user-a');
  expect(view('user-a', 'Old note').tabs.map((t) => [t.name, t.body])).toEqual([['Notes', 'Old note'], ['Note 2', '']]);
  expect(saved().map((t) => t.id)).toEqual(['user-a', added.id]);
});

it('a new tab goes last even when this device’s clock is behind, with a name no other tab has', () => {
  const tabs = [tab('home'), tab('Note 3', { created_at: '2999-01-01T00:00:00+00:00' })];
  both('user-a', ...tabs);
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
  both('user-a', tab('work'));
  await flushTabs('user-a');
  expect(db.sent).toMatchObject([{ id: 'home', name: 'Groceries', body: 'milk' }]);
});

it('a save after the first is one request, so text typed just before the app is hidden still goes out', async () => {
  editTab(view().tabs[0], { body: 'Buy' });
  await flushTabs('user-a');
  db.reads = 0;
  editTab(view().tabs[0], { body: 'Buy milk' });
  await flushTabs('user-a');
  expect(db.reads).toBe(0);
  expect(db.rows[0]).toMatchObject({ body: 'Buy milk' });
});

it('text rewritten after a note’s first save lost its answer makes no copy of the earlier text', async () => {
  both('user-a');
  const added = addTab(view('user-a').tabs);
  editTab(added, { body: 'milk' });
  db.beforeUpsert = () => {
    if (db.rows.length === 0) return;
    db.beforeUpsert = () => {};
    onServer(...(db.rows as ScratchTab[]), { ...added, body: 'milk' });
    throw new Error('answer lost');
  };
  await flushTabs('user-a').catch(() => {});
  editTab(added, { body: 'eggs' });
  await flushTabs('user-a');
  expect(bodies()).toEqual([['Notes', ''], ['Note 2', 'eggs']]);
});

const bodies = () => db.rows.map((r) => [(r as ScratchTab).name, (r as ScratchTab).body]);

it('typing in a note another device changed keeps both texts: this one here, the other in its own tab', async () => {
  both('user-a', tab('home', { name: 'Groceries', body: 'milk' }));
  onServer(tab('home', { name: 'Groceries', body: 'milk\neggs', color: '#f09a92' }));
  editTab(tab('home', { name: 'Groceries', body: 'milk' }), { body: 'milk!' });
  await flushTabs('user-a');
  expect(bodies()).toEqual([['Groceries', 'milk!'], ['Groceries (other device)', 'milk\neggs']]);
  expect(view()).toMatchObject({ status: 'saved', tabs: [{ id: 'home', body: 'milk!' }, { body: 'milk\neggs', color: '#f09a92' }] });
  editTab(view().tabs[0], { body: 'milk?' });
  await flushTabs('user-a');
  expect(bodies()).toEqual([['Groceries', 'milk?'], ['Groceries (other device)', 'milk\neggs']]);
});

it('the other device’s text gets no tab of its own when nothing in it would be lost', async () => {
  both('user-a', tab('home', { body: 'milk' }));
  onServer(tab('home', { name: 'Renamed', body: 'milk' }));
  editTab(tab('home', { body: 'milk' }), { body: 'eggs' });
  await flushTabs('user-a');
  expect(bodies()).toEqual([['Renamed', 'eggs']]);
  onServer(tab('home', { name: 'Renamed', body: 'bread' }));
  editTab(view().tabs[0], { body: 'bread and eggs' });
  await flushTabs('user-a');
  expect(bodies()).toEqual([['Renamed', 'bread and eggs']]);
});

it('a change that lands on the server between the check and the save is kept too', async () => {
  both('user-a', tab('home', { body: 'milk' }));
  db.beforeUpdate = () => {
    db.beforeUpdate = () => {};
    onServer(tab('home', { body: 'eggs' }));
  };
  editTab(tab('home', { body: 'milk' }), { body: 'milk!' });
  await flushTabs('user-a');
  expect(bodies()).toEqual([['home', 'milk!'], ['home (other device)', 'eggs']]);
});

it('two devices making the first note at the same moment keep both texts', async () => {
  both('new-user');
  const [first] = view('new-user').tabs;
  const otherSavesFirst = () => {
    Object.assign(db, { beforeUpdate: () => {}, beforeUpsert: () => {} });
    onServer(tab('new-user', { user_id: 'new-user', name: 'Notes', body: 'eggs' }));
  };
  Object.assign(db, { beforeUpdate: otherSavesFirst, beforeUpsert: otherSavesFirst });
  editTab(first, { body: 'milk' });
  await flushTabs('new-user');
  expect(bodies()).toEqual([['Notes', 'milk'], ['Notes (other device)', 'eggs']]);
  expect(view('new-user').status).toBe('saved');
});

it('text this device sent itself is never taken for another device’s, even when the answer was lost or more was typed', async () => {
  both('user-a', tab('home', { body: 'milk' }));
  editTab(tab('home', { body: 'milk' }), { body: 'milk and eggs' });
  db.beforeUpdate = () => {
    db.beforeUpdate = () => {};
    onServer(tab('home', { body: 'milk and eggs' }));
    throw new Error('answer lost');
  };
  await flushTabs('user-a').catch(() => {});
  editTab(view().tabs[0], { body: 'milk and' });
  holdNext();
  const first = flushTabs('user-a');
  await tick();
  editTab(view().tabs[0], { body: 'tea' });
  release();
  await first;
  await flushTabs('user-a');
  expect(bodies()).toEqual([['home', 'tea']]);
});

it('a failed copy leaves the other device’s text alone, and the next save makes one copy', async () => {
  const name = 'N'.repeat(40);
  both('user-a', tab('home', { name, body: 'milk' }));
  onServer(tab('home', { name, body: 'eggs' }));
  db.fail = ({ id }) => id !== 'home';
  editTab(tab('home', { name, body: 'milk' }), { body: 'milk!' });
  await flushTabs('user-a');
  expect(bodies()).toEqual([[name, 'eggs']]);
  expect(view().status).toBe('failed');
  db.fail = () => false;
  await flushTabs('user-a');
  expect(bodies()).toEqual([[name, 'milk!'], [`${'N'.repeat(25)} (other device)`, 'eggs']]);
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
  db.fail = () => true;
  editTab(tab('home'), { body: 'Buy eggs' });
  await flushTabs('user-a');
  expect(view()).toMatchObject({ status: 'failed', tabs: [{ body: 'Buy eggs' }, {}] });
  db.fail = () => false;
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
  db.rows = [...db.rows, tab('theirs', { user_id: 'user-b' })] as typeof db.rows;
  cached('user-b', tab('theirs', { user_id: 'user-b' }));
  release();
  await Promise.all([first, second]);
  editTab(tab('theirs', { user_id: 'user-b' }), { body: 'B’s note' });
  await flushTabs('user-b');
  expect(db.sent).toMatchObject([{ user_id: 'user-a', body: 'Buy' }, { user_id: 'user-b', body: 'B’s note' }]);
  expect(view('user-b')).toMatchObject({ status: 'saved', tabs: [{ body: 'B’s note' }] });
  expect(saved('user-a')).toBeUndefined();
  cached('user-a', tab('home', { body: 'Buy' }));
  expect(view('user-a')).toMatchObject({ status: 'failed', tabs: [{ body: 'Buy milk' }] });
});

it('a deleted tab leaves at once, and undo puts it back where it was with its text', async () => {
  const home = tab('home', { body: 'milk', color: '#f09a92' });
  removeTab(home);
  expect(view().tabs.map((t) => t.id)).toEqual(['work']);
  await flushTabs('user-a');
  expect(db.sent).toEqual([{ user_id: 'user-a', id: 'home' }]);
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

it('pressing + never overwrites a first note that another device has already changed', async () => {
  both('user-a');
  const stale = view('user-a', 'Old note').tabs;
  onServer(tab('user-a', { name: 'Class', color: '#84b4dc', body: 'Newer text' }));
  addTab(stale);
  await flushTabs('user-a');
  expect(db.rows[0]).toMatchObject({ name: 'Class', color: '#84b4dc', body: 'Newer text' });
  expect(view('user-a', 'Old note').tabs.map((t) => t.body)).toEqual(['Newer text', '']);
});

it('coloring a first note that another device has already changed keeps that device’s text', async () => {
  both('user-a');
  const [stale] = view('user-a', 'Old note').tabs;
  onServer(tab('user-a', { name: 'Class', body: 'Newer text' }));
  editTab(stale, { color: '#fcd056' });
  await flushTabs('user-a');
  expect(db.rows).toMatchObject([{ name: 'Class', color: '#fcd056', body: 'Newer text' }]);
  expect(view().tabs).toMatchObject([{ name: 'Class', color: '#fcd056', body: 'Newer text' }]);
});

it('a tab another device deleted, still in this device’s copy, comes back whole when it’s changed here', async () => {
  cached('user-a', tab('home', { name: 'Groceries', body: 'milk' }));
  onServer();
  editTab(tab('home', { name: 'Groceries', body: 'milk' }), { color: '#fcd056' });
  await flushTabs('user-a');
  expect(db.rows).toMatchObject([{ name: 'Groceries', color: '#fcd056', body: 'milk' }]);
});

it('undo after a delete whose answer was lost puts the whole tab back', async () => {
  const home = tab('home', { name: 'Groceries', body: 'milk' });
  both('user-a', home);
  db.fail = () => true;
  removeTab(home);
  await flushTabs('user-a');
  db.fail = () => false;
  onServer();
  editTab(home, {});
  await flushTabs('user-a');
  expect(db.rows).toMatchObject([{ name: 'Groceries', body: 'milk' }]);
});

it('no other tab is saved before the old note is, so it can’t be left out of the list', async () => {
  both('user-a');
  db.fail = ({ id }) => id === 'user-a';
  addTab(view('user-a', 'Old note').tabs);
  await flushTabs('user-a');
  expect(db.rows).toEqual([]);
  expect(view('user-a', 'Old note')).toMatchObject({ status: 'failed', tabs: [{ body: 'Old note' }, { name: 'Note 2' }] });
  db.fail = () => false;
  await flushTabs('user-a');
  expect(db.rows).toMatchObject([{ body: 'Old note' }, { name: 'Note 2' }]);
});

it('deleting the old note’s tab clears the old copy, so it never comes back', async () => {
  db.oldNotes = { 'user-a': 'Old note' };
  both('user-a', tab('user-a'), tab('work'));
  removeTab(tab('user-a'));
  await flushTabs('user-a');
  expect(db.oldNotes).toEqual({ 'user-a': '' });
});

it('undo keeps text that was still waiting to save when the tab was deleted', async () => {
  holdNext();
  editTab(tab('home'), { body: 'Buy' });
  void flushTabs('user-a');
  await tick();
  editTab(tab('home'), { body: 'Buy milk' });
  removeTab(view().tabs[0]);
  editTab(tab('home', { body: 'Buy milk' }), {});
  release();
  await flushTabs('user-a');
  expect(view()).toMatchObject({ status: 'saved', tabs: [{ body: 'Buy milk' }, {}] });
  expect(db.rows).toContainEqual(tab('home', { body: 'Buy milk' }));
});

it('undo keeps text whose save and delete both failed', async () => {
  db.fail = () => true;
  editTab(tab('home'), { body: 'Buy milk' });
  await flushTabs('user-a');
  removeTab(view().tabs[0]);
  await flushTabs('user-a');
  expect(view()).toMatchObject({ status: 'failed', tabs: [{ id: 'work' }] });
  db.fail = () => false;
  editTab(tab('home', { body: 'Buy milk' }), {});
  await flushTabs('user-a');
  expect(db.rows).toContainEqual(tab('home', { body: 'Buy milk' }));
});

it('an edit that lost a race with another device’s first save stays unsaved until it really lands', async () => {
  both('user-a');
  const [first] = view('user-a', 'Old note').tabs;
  db.beforeUpsert = () => onServer(tab('user-a', { body: 'Newer text' }));
  editTab(first, { color: '#fcd056' });
  await flushTabs('user-a');
  expect(view().status).toBe('failed');
  await flushTabs('user-a');
  expect(view().status).toBe('saved');
  expect(db.rows).toMatchObject([{ body: 'Newer text', color: '#fcd056' }]);
});

const day = (n: number) => `2026-01-0${n}T00:00:00+00:00`;
const three = () => [tab('a', { created_at: day(1) }), tab('b', { created_at: day(2) }), tab('c', { created_at: day(3) })];
const order = () => view().tabs.map((t) => t.id).join('');

it.each([['a', 1, 'bac'], ['a', 2, 'bca'], ['c', 0, 'cab'], ['c', 1, 'acb'], ['b', 1, 'abc'], ['c', 9, 'abc']])('moving tab %s to place %i gives %s, saving only that tab', async (id, to, expected) => {
  both('user-a', ...three());
  moveTab(view().tabs, id, to);
  expect(order()).toBe(expected);
  await flushTabs('user-a');
  expect(order()).toBe(expected);
  expect(db.sent.map((s) => (s as Row).id)).toEqual(expected === 'abc' ? [] : [id]);
});

it('tabs can swap places any number of times', async () => {
  both('user-a', ...three());
  for (let i = 0; i < 200; i++) {
    const was = order();
    moveTab(view().tabs, was[2], 1);
    expect(order()).toBe(was[0] + was[2] + was[1]);
    await flushTabs('user-a');
  }
});

it('a new tab still goes last after another was moved to the end', () => {
  both('user-a', ...three().map((t) => ({ ...t, created_at: `2999${t.created_at.slice(4)}` })));
  moveTab(view().tabs, 'a', 2);
  const added = addTab(view().tabs);
  expect(view().tabs.map((t) => t.id)).toEqual(['b', 'c', 'a', added.id]);
});

it('two tabs given the same place on two devices don’t swap when one is typed in', () => {
  both('user-a', ...three().map((t) => ({ ...t, position: t.id === 'c' ? 2 : 1 })));
  editTab(view().tabs[0], { body: 'milk' });
  expect(order()).toBe('abc');
});
