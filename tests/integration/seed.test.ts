import { describe, expect, it } from 'vitest';
import { createServiceClient } from '../../server/supabase';
import { DEV_USER_ID, signIn, supabaseUp } from './helpers';

const CLASS_IDS = [1, 2, 3].map((k) => `c0000000-0000-0000-0000-00000000000${k}`);
const copyId = (id: string, n: number) => `${id.slice(0, 14)}000${n}${id.slice(18)}`;

describe.skipIf(!supabaseUp)('seed: one copy of the dev user per browser-test worker', () => {
  const seededClasses = async (n: number) => {
    const { data, error } = await createServiceClient().from('classes')
      .select('id, name, user_id, semester_id, class_patterns(user_id, kind, weekdays, start_time, end_time)')
      .in('id', CLASS_IDS.map((id) => copyId(id, n))).order('id').order('start_time', { referencedTable: 'class_patterns' });
    if (error) throw error;
    return data;
  };

  it.each([1, 2, 3, 4, 5, 6, 7])('copy %i has the same classes under its own ids', async (n) => {
    const original = await seededClasses(0);
    expect(original).toHaveLength(3);
    expect(await seededClasses(n)).toEqual(original.map((c) => ({
      ...c, id: copyId(c.id, n), user_id: copyId(c.user_id, n), semester_id: copyId(c.semester_id, n),
      class_patterns: c.class_patterns.map((p) => ({ ...p, user_id: copyId(p.user_id, n) })),
    })));
  });

  it('a copy signs in and sees only its own rows', async () => {
    const { data } = await (await signIn('dev3@penciled.local')).from('classes').select('user_id');
    expect(new Set(data!.map((c) => c.user_id))).toEqual(new Set([copyId(DEV_USER_ID, 3)]));
  });
});
