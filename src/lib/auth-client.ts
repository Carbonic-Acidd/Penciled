import { GoTrueClient } from '@supabase/auth-js';
import { trackedFetch } from './online';
import { ANON_KEY, SESSION_KEY, SUPABASE_URL } from './supabase-env';

export const authClient = new GoTrueClient({
  url: new URL('auth/v1', SUPABASE_URL).href,
  headers: { Authorization: `Bearer ${ANON_KEY}`, apikey: ANON_KEY },
  storageKey: SESSION_KEY,
  autoRefreshToken: true,
  persistSession: true,
  detectSessionInUrl: true,
  flowType: 'implicit',
  fetch: trackedFetch,
});
