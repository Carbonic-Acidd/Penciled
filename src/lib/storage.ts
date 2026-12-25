import { StorageClient } from '@supabase/storage-js';
import { authedFetch } from './auth';
import { SUPABASE_URL } from './supabase-env';

export const storage = new StorageClient(new URL('storage/v1', SUPABASE_URL).href, {}, authedFetch);
