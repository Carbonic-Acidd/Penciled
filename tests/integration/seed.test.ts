import { describe, expect, it } from 'vitest';
import { POST as authPost } from '../../api/auth';
import { USER_HEADER } from '../../shared/auth';
import { browserDb, databaseUp, owner } from './helpers';

const SEEDED_DEV_ID = '11111111-1111-1111-1111-111111111111';
const CLASS_IDS = [1, 2, 3].map((k) => `c0000000-0000-0000-0000-00000000000${k}`);
const copyId = (id: string, n: number) => `${id.slice(0, 14)}000${n}${id.slice(18)}`;
type Seeded = { id: string; name: string; user_id: string; semester_id: string; patterns: { user_id: string }[] };

describe.skipIf(!databaseUp)('seed: one copy of the dev user per browser-test worker', () => {
  const seededClasses = async (n: number) => (await owner.query<Seeded>(
    `select c.id, c.name, c.user_id, c.semester_id, (select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'kind', p.kind, 'weekdays', p.weekdays,
      'start_time', p.start_time, 'end_time', p.end_time) order by p.start_time) from class_patterns p where p.class_id = c.id) as patterns
      from classes c where c.id = any ($1) order by c.id`, [CLASS_IDS.map((id) => copyId(id, n))])).rows;

  it.each([1, 2, 3, 4, 5, 6, 7])('copy %i has the same classes under its own ids', async (n) => {
    const original = await seededClasses(0);
    expect(original).toHaveLength(3);
    expect(await seededClasses(n)).toEqual(original.map((c) => ({
      ...c, id: copyId(c.id, n), user_id: copyId(c.user_id, n), semester_id: copyId(c.semester_id, n),
      patterns: c.patterns.map((p) => ({ ...p, user_id: copyId(p.user_id, n) })),
    })));
  });

  it('a copy signs in and sees only its own rows', async () => {
    const res = await authPost(new Request('http://localhost/api/auth', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sign-in', email: 'dev3@penciled.local', password: 'password123' }),
    }));
    expect(res.status).toBe(200);
    const copy = browserDb({ Cookie: res.headers.get('set-cookie')!.split(';')[0], [USER_HEADER]: copyId(SEEDED_DEV_ID, 3) });
    const { data } = await copy.from('classes').select('user_id');
    expect(new Set(data!.map((c) => c.user_id))).toEqual(new Set([copyId(SEEDED_DEV_ID, 3)]));
  });
});
