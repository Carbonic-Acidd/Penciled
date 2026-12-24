import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../shared/database.types';
import { DEV_USER_ID, OTHER_USER_ID, signIn, supabaseUp } from './helpers';

// Untyped client: these tests loop over tables generically.
type Db = SupabaseClient;
type Table = keyof Database['public']['Tables'];

// User B must not be able to read or change any of user A's rows, in any table or in storage.
describe.skipIf(!supabaseUp)('row-level security: user isolation', () => {
  let a: Db;
  let b: Db;
  const ids: Partial<Record<Table, string>> = {};
  const filePath = `${DEV_USER_ID}/rls-test/syllabus.txt`;

  beforeAll(async () => {
    a = (await signIn('dev@penciled.local')) as unknown as Db;
    b = (await signIn('other@penciled.local')) as unknown as Db;

    const one = async (table: Table, row: Record<string, unknown>) => {
      const { data, error } = await a.from(table).insert(row).select('id').single();
      if (error) throw new Error(`${table}: ${error.message}`);
      ids[table] = data.id;
    };
    await one('semesters', { name: 'RLS semester', start_date: '2026-01-01', end_date: '2026-05-01' });
    await one('classes', { name: 'RLS class', semester_id: ids.semesters, start_date: '2026-01-01', end_date: '2026-05-01' });
    await one('class_patterns', { class_id: ids.classes, weekdays: [1], start_time: '09:00', end_time: '10:00' });
    await one('coursework', { class_id: ids.classes, kind: 'assignment', title: 'RLS hw', due_at: '2026-02-01T15:00:00Z' });
    await one('events', { title: 'RLS event', starts_at: '2026-02-01T15:00:00Z' });
    await one('occurrence_completions', { class_id: ids.classes, occurrence_date: '2026-01-05', occurrence_time: '09:00' });
    await one('saved_colors', { name: 'RLS color', hex: '#123456' });
    await one('canvas_courses', { canvas_course_id: 999001, name: 'RLS course', class_id: ids.classes });
    await one('review_items', { source: 'canvas', kind: 'coursework_new', payload: { title: 'x' } });
    await one('push_subscriptions', { endpoint: 'https://push.example/rls', p256dh: 'k', auth: 'a' });
    await one('quick_add_batches', { result: { summary: 'RLS batch' } });

    const up = await a.storage.from('syllabi').upload(filePath, new Blob(['secret syllabus']), { upsert: true });
    if (up.error) throw up.error;
  });

  afterAll(async () => {
    if (!a) return;
    await a.from('semesters').delete().eq('id', ids.semesters!); // cascades to class rows
    await a.from('events').delete().eq('id', ids.events!);
    await a.from('saved_colors').delete().eq('id', ids.saved_colors!);
    await a.from('review_items').delete().eq('id', ids.review_items!);
    await a.from('push_subscriptions').delete().eq('id', ids.push_subscriptions!);
    await a.from('quick_add_batches').delete().eq('id', ids.quick_add_batches!);
    await a.from('canvas_courses').delete().eq('id', ids.canvas_courses!);
    await a.storage.from('syllabi').remove([filePath]);
  });

  const tables: Table[] = [
    'semesters', 'classes', 'class_patterns', 'coursework', 'events', 'occurrence_completions',
    'saved_colors', 'canvas_courses', 'review_items', 'push_subscriptions', 'quick_add_batches',
  ];

  it.each(tables)('%s: B cannot read, change or delete A’s row', async (table) => {
    const id = ids[table]!;
    const read = await b.from(table).select('*').eq('id', id);
    expect(read.data).toEqual([]);

    const changed = await b.from(table).update({ created_at: '2000-01-01T00:00:00Z' }).eq('id', id).select('id');
    expect(changed.data ?? []).toEqual([]);

    const deleted = await b.from(table).delete().eq('id', id).select('id');
    expect(deleted.data ?? []).toEqual([]);

    const stillThere = await a.from(table).select('id').eq('id', id);
    expect(stillThere.data).toHaveLength(1);
  });

  it('profiles: B sees only its own profile and cannot change A’s', async () => {
    const all = await b.from('profiles').select('user_id');
    expect(all.data?.map((r: { user_id: string }) => r.user_id)).toEqual([OTHER_USER_ID]);
    const changed = await b.from('profiles').update({ scratch_pad: 'hacked' }).eq('user_id', DEV_USER_ID).select('user_id');
    expect(changed.data ?? []).toEqual([]);
  });

  it('B cannot insert rows owned by A', async () => {
    const res = await b.from('events').insert({ user_id: DEV_USER_ID, title: 'spoof', starts_at: '2026-02-01T00:00:00Z' });
    expect(res.error).not.toBeNull();
  });

  it('B cannot attach its rows to A’s parents (composite foreign keys)', async () => {
    const res = await b.from('classes').insert({ name: 'x', semester_id: ids.semesters!, start_date: '2026-01-01', end_date: '2026-02-01' });
    expect(res.error).not.toBeNull();
  });

  it('user_secrets is unreadable from the browser for everyone', async () => {
    for (const client of [a, b]) {
      const res = await client.from('user_secrets').select('*');
      expect(res.data ?? []).toEqual([]);
    }
  });

  it('storage: B cannot read, list, overwrite or delete A’s syllabus', async () => {
    const dl = await b.storage.from('syllabi').download(filePath);
    expect(dl.error).not.toBeNull();
    const list = await b.storage.from('syllabi').list(`${DEV_USER_ID}/rls-test`);
    expect(list.data ?? []).toEqual([]);
    const put = await b.storage.from('syllabi').upload(filePath, new Blob(['evil']), { upsert: true });
    expect(put.error).not.toBeNull();
    await b.storage.from('syllabi').remove([filePath]);
    const own = await a.storage.from('syllabi').download(filePath);
    expect(await own.data?.text()).toBe('secret syllabus');
  });
});
