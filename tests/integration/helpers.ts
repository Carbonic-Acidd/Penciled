import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll } from 'vitest';
import { quickAdd } from '../../server/quick-add/quick-add';
import { createServiceClient } from '../../server/supabase';
import type { Database } from '../../shared/database.types';
import type { QuickAddResult } from '../../shared/quick-add';

export const DEV_USER_ID = randomUUID();
export const OTHER_USER_ID = randomUUID();

const seededUsers = [
  { email: 'dev@penciled.local', seedId: '11111111-1111-1111-1111-111111111111', id: DEV_USER_ID },
  { email: 'other@penciled.local', seedId: '22222222-2222-2222-2222-222222222222', id: OTHER_USER_ID },
];

const copyPrefix = randomUUID().slice(1, 8);
const copyId = (seedId: string) => `${seedId[0]}${copyPrefix}${seedId.slice(8)}`;
export const SEMESTER_ID = copyId('a0000000-0000-0000-0000-000000000001');
export const CS_3500_ID = copyId('c0000000-0000-0000-0000-000000000001');
export const MATH_2331_ID = copyId('c0000000-0000-0000-0000-000000000002');

const url = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';

/** True when local Supabase is reachable; integration suites skip otherwise. */
export const supabaseUp: boolean = await fetch(`${url}/auth/v1/health`, {
  headers: { apikey: process.env.SUPABASE_ANON_KEY ?? '' },
})
  .then((r) => r.ok)
  .catch(() => false);
if (!supabaseUp) {
  // CI sets REQUIRE_SUPABASE so a broken database setup fails the run instead of silently skipping these suites.
  if (process.env.REQUIRE_SUPABASE) throw new Error(`Local Supabase not reachable at ${url}, and REQUIRE_SUPABASE is set.`);
  console.warn('Local Supabase not reachable: integration tests skipped. Run `npm run db:start`.');
}

const PASSWORD123_HASH = '$2a$06$eazwkDFIBEF5FgPRzoCi6.9EErreWVIA0DT1.Srj9ERxx5RT4VSpK';
const copyEmail = (email: string) => `${copyPrefix}-${email}`;

async function copySeededUser({ email, seedId, id }: (typeof seededUsers)[number]) {
  const service = createServiceClient();
  const [profile, semesters, classes, patterns, coursework, events, colors] = await Promise.all([
    service.from('profiles').select('*').eq('user_id', seedId).single().throwOnError(),
    service.from('semesters').select('*').eq('user_id', seedId).throwOnError(),
    service.from('classes').select('*').eq('user_id', seedId).throwOnError(),
    service.from('class_patterns').select('*').eq('user_id', seedId).throwOnError(),
    service.from('coursework').select('*').eq('user_id', seedId).throwOnError(),
    service.from('events').select('*').eq('user_id', seedId).throwOnError(),
    service.from('saved_colors').select('*').eq('user_id', seedId).throwOnError(),
  ]);
  const { error } = await service.auth.admin.createUser({ id, email: copyEmail(email), password_hash: PASSWORD123_HASH, email_confirm: true });
  if (error) throw error;
  const own = <T extends { id: string }>(row: T) => ({ ...row, id: copyId(row.id), user_id: id });
  const ownInClass = <T extends { id: string; class_id: string }>(row: T) => ({ ...own(row), class_id: copyId(row.class_id) });
  await Promise.all([
    service.from('profiles').upsert({ ...profile.data, user_id: id }).throwOnError(),
    service.from('events').insert(events.data.map(own)).throwOnError(),
    service.from('saved_colors').insert(colors.data.map(own)).throwOnError(),
    service.from('semesters').insert(semesters.data.map(own)).throwOnError(),
  ]);
  await service.from('classes').insert(classes.data.map((row) => ({ ...own(row), semester_id: copyId(row.semester_id) }))).throwOnError();
  await Promise.all([
    service.from('class_patterns').insert(patterns.data.map(ownInClass)).throwOnError(),
    service.from('coursework').insert(coursework.data.map(ownInClass)).throwOnError(),
  ]);
}

if (supabaseUp) {
  await Promise.all(seededUsers.map(copySeededUser));
  afterAll(async () => {
    const service = createServiceClient();
    for (const { error } of await Promise.all(seededUsers.map(({ id }) => service.auth.admin.deleteUser(id)))) if (error) throw error;
  });
}

export async function signIn(email: string): Promise<SupabaseClient<Database>> {
  const client = createClient<Database>(url, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email: copyEmail(email), password: 'password123' });
  if (error) throw error;
  return client;
}

export async function accessToken(client: SupabaseClient<Database>): Promise<string> {
  const { data } = await client.auth.getSession();
  return data.session!.access_token;
}

export function anonClient(): SupabaseClient<Database> {
  return createClient<Database>(url, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
}

export async function quickAddChanges(...args: Parameters<typeof quickAdd>): Promise<QuickAddResult> {
  const reply = await quickAdd(...args);
  if (reply.action === 'answer') throw new Error(`Answered instead of changing anything: ${reply.summary}`);
  return reply;
}
