import { PostgrestClient } from '@supabase/postgrest-js';
import type { Database } from '../../shared/database.types';
import { auth, authedFetch } from './auth';
import { SUPABASE_URL } from './supabase-env';

const rest = new PostgrestClient<Database>(new URL('rest/v1', SUPABASE_URL).href, { schema: 'public', fetch: authedFetch });

export const supabase = Object.assign(rest, { auth });
