import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../shared/database.types';

export const DEV_USER_ID = '11111111-1111-1111-1111-111111111111';
export const OTHER_USER_ID = '22222222-2222-2222-2222-222222222222';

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

export async function signIn(email: string): Promise<SupabaseClient<Database>> {
  const client = createClient<Database>(url, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({ email, password: 'password123' });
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
