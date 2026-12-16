import { hashToken, randomToken } from './crypto.js';
import type { TablesInsert } from '../shared/database.types.js';
import type { Db } from './supabase.js';

export type TokenPurpose = 'quick_add' | 'ics';

/** Issue a new token (invalidating the old one). The plain token is returned once and never stored. */
export async function resetToken(service: Db, userId: string, purpose: TokenPurpose): Promise<string> {
  const token = randomToken();
  const hash = hashToken(token);
  const row: TablesInsert<'user_secrets'> = purpose === 'ics' ? { user_id: userId, ics_token_hash: hash } : { user_id: userId, quick_add_token_hash: hash };
  const { error } = await service.from('user_secrets').upsert(row);
  if (error) throw error;
  return token;
}

export async function userIdForToken(service: Db, purpose: TokenPurpose, token: string): Promise<string | null> {
  if (!token || token.length < 20) return null;
  const column = purpose === 'ics' ? 'ics_token_hash' : 'quick_add_token_hash';
  const { data, error } = await service.from('user_secrets').select('user_id').eq(column, hashToken(token)).maybeSingle();
  if (error) throw error; // a DB failure must not look like a wrong token
  return data?.user_id ?? null;
}
