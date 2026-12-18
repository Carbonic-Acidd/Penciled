import { hashToken, randomToken } from './crypto.js';
import type { TablesInsert } from '../shared/database.types.js';
import type { TokenStatus } from '../shared/tokens.js';
import type { Db } from './supabase.js';

export type TokenPurpose = 'quick_add' | 'ics';


/** Issue a new token (invalidating the old one). The plain token is returned once and never stored. */
export async function resetToken(service: Db, userId: string, purpose: TokenPurpose): Promise<string> {
  const token = randomToken();
  const hash = hashToken(token);
  const row: TablesInsert<'user_secrets'> =
    purpose === 'ics'
      ? { user_id: userId, ics_token_hash: hash }
      : { user_id: userId, quick_add_token_hash: hash, quick_add_token_created_at: new Date().toISOString(), quick_add_token_last_used_at: null };
  const { error } = await service.from('user_secrets').upsert(row);
  if (error) throw error;
  return token;
}

/**
 * The user a token belongs to, or null. A quick-add token also records when it was last used, in the same single
 * query, so the Shortcut setup page can say "Connected". The ICS feed is polled by calendar apps, so it isn't stamped.
 */
export async function userIdForToken(service: Db, purpose: TokenPurpose, token: string): Promise<string | null> {
  if (!token || token.length < 20) return null;
  const hash = hashToken(token);
  const { data, error } =
    purpose === 'ics'
      ? await service.from('user_secrets').select('user_id').eq('ics_token_hash', hash).maybeSingle()
      : await service.from('user_secrets').update({ quick_add_token_last_used_at: new Date().toISOString() }).eq('quick_add_token_hash', hash).select('user_id').maybeSingle();
  if (error) throw error; // a DB failure must not look like a wrong token
  return data?.user_id ?? null;
}

export async function tokenStatus(service: Db, userId: string): Promise<TokenStatus> {
  const { data, error } = await service
    .from('user_secrets')
    .select('quick_add_token_hash, quick_add_token_created_at, quick_add_token_last_used_at, ics_token_hash')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return {
    quickAdd: { exists: !!data?.quick_add_token_hash, createdAt: data?.quick_add_token_created_at ?? null, lastUsedAt: data?.quick_add_token_last_used_at ?? null },
    ics: { exists: !!data?.ics_token_hash },
  };
}
