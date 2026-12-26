import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OTHER_USER_ID, databaseUp, signIn } from './helpers';

// A double tap on "Save and use" must not save the same color twice: names are unique per user,
// ignoring case and surrounding spaces. Other users keep their own names.
describe.skipIf(!databaseUp)('saved colors: one per name', () => {
  let a: Awaited<ReturnType<typeof signIn>>;
  let b: Awaited<ReturnType<typeof signIn>>;
  const NAME = 'Integration Clubs';

  beforeAll(async () => {
    a = await signIn('dev@penciled.local');
    b = await signIn('other@penciled.local');
  });

  afterAll(async () => {
    await a.from('saved_colors').delete().ilike('name', `%${NAME}%`);
    await b.from('saved_colors').delete().ilike('name', `%${NAME}%`);
  });

  it('refuses a second color with the same name, even sent at the same moment', async () => {
    const results = await Promise.all([a.from('saved_colors').insert({ name: NAME, hex: '#7c3aed' }), a.from('saved_colors').insert({ name: NAME, hex: '#7c3aed' })]);
    expect(results.filter((r) => !r.error)).toHaveLength(1);
    expect(results.find((r) => r.error)?.error?.code).toBe('23505');
    const { error } = await a.from('saved_colors').insert({ name: ` ${NAME.toLowerCase()} `, hex: '#000000' });
    expect(error?.code).toBe('23505');
    const { data } = await a.from('saved_colors').select('id').ilike('name', `%${NAME}%`);
    expect(data).toHaveLength(1);
  });

  it('lets another user save the same name', async () => {
    const { error } = await b.from('saved_colors').insert({ name: NAME, hex: '#7c3aed' });
    expect(error).toBeNull();
    const { data } = await b.from('saved_colors').select('user_id').eq('name', NAME).single();
    expect(data?.user_id).toBe(OTHER_USER_ID);
  });
});
