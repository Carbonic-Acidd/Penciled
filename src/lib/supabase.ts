import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../shared/database.types';
import { trackedFetch } from './online';

const url = import.meta.env.VITE_SUPABASE_URL;

/** Where supabase-js keeps the session in localStorage: its own default name, spelled out so it can be read offline. */
export const SESSION_KEY = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;

export const supabase = createClient<Database>(url, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { storageKey: SESSION_KEY },
  // Every request tells online.ts whether the server could be reached.
  global: { fetch: trackedFetch },
});
