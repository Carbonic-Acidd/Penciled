import { beforeEach, expect, it, vi } from 'vitest';
import { saveNote, unsavedNote } from './save-note';

const db = vi.hoisted(() => ({
  profile: { user_id: 'user-a', scratch_pad: '' } as { user_id: string; scratch_pad: string },
  writes: [] as string[],
  fail: false,
  hold: null as Promise<void> | null,
}));

vi.mock('../../lib/cache', () => ({
  read: () => ({ data: db.profile }),
  revalidate: async () => {},
  setCached: (_key: string, update: (p: typeof db.profile) => typeof db.profile) => void (db.profile = update(db.profile)),
  useCached: () => ({}),
}));
vi.mock('../../lib/online', () => ({ isOnline: () => true, OFFLINE_EDIT: 'offline' }));
vi.mock('../../lib/status-bar', () => ({ nudgeStatusBar: () => {} }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => {} },
    from: () => ({
      update: (changes: { scratch_pad: string }) => ({
        eq: async (_col: string, userId: string) => {
          const hold = db.hold;
          db.hold = null;
          await hold;
          if (db.fail) return (db.fail = false, { error: new Error('offline') });
          db.writes.push(`${userId}: ${changes.scratch_pad}`);
          return { error: null };
        },
      }),
    }),
  },
}));

const tick = () => new Promise((r) => setTimeout(r, 0));
let release = () => {};
const holdNextWrite = () => void (db.hold = new Promise<void>((r) => (release = r)));

beforeEach(() => {
  db.profile = { user_id: 'user-a', scratch_pad: '' };
  db.writes = [];
});

it('saves one at a time, so a slow earlier save never lands after a newer one', async () => {
  holdNextWrite();
  const first = saveNote('Buy', 'user-a');
  const second = saveNote('Buy milk', 'user-a');
  await tick();
  release();
  await Promise.all([first, second]);
  expect(db.writes).toEqual(['user-a: Buy', 'user-a: Buy milk']);
});

it('a save still waiting when someone else signs in never writes into their profile', async () => {
  holdNextWrite();
  const first = saveNote('Buy', 'user-a');
  const second = saveNote('Buy milk', 'user-a');
  await tick();
  db.profile = { user_id: 'user-b', scratch_pad: 'B’s note' };
  release();
  await first;
  await expect(second).rejects.toThrow();
  expect(db.writes).toEqual(['user-a: Buy']);
  expect(db.profile.scratch_pad).toBe('B’s note');
});

it('a failed save still lets the next one go', async () => {
  db.fail = true;
  await expect(saveNote('a', 'user-a')).rejects.toThrow('offline');
  await saveNote('ab', 'user-a');
  expect(db.writes).toEqual(['user-a: ab']);
});

it('keeps the text of a failed save for the user who typed it, until a newer save lands', async () => {
  holdNextWrite();
  const first = saveNote('Buy', 'user-a');
  const second = saveNote('Buy milk', 'user-a');
  await tick();
  db.fail = true;
  release();
  await expect(first).rejects.toThrow('offline');
  expect(unsavedNote('user-a')).toBeUndefined();
  await second;
  expect(unsavedNote('user-a')).toBeUndefined();
  db.fail = true;
  await expect(saveNote('Buy eggs', 'user-a')).rejects.toThrow('offline');
  expect(unsavedNote('user-a')).toBe('Buy eggs');
  expect(unsavedNote('user-b')).toBeUndefined();
  db.profile = { user_id: 'user-b', scratch_pad: '' };
  await saveNote('B’s own', 'user-b');
  expect(unsavedNote('user-a')).toBe('Buy eggs');
  db.profile = { user_id: 'user-a', scratch_pad: '' };
  await saveNote('Buy eggs', 'user-a');
  expect(unsavedNote('user-a')).toBeUndefined();
});
