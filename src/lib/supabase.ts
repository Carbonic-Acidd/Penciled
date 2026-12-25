import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../shared/database.types';
import { trackedFetch } from './online';
import { SESSION_KEY } from './session-key';

const url = import.meta.env.VITE_SUPABASE_URL;

export const supabase = createClient<Database>(url, import.meta.env.VITE_SUPABASE_ANON_KEY, {
  auth: { storageKey: SESSION_KEY },
  // Every request tells online.ts whether the server could be reached.
  global: { fetch: trackedFetch },
});
