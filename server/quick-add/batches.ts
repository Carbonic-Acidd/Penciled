import { randomUUID } from 'node:crypto';
import { QUICK_ADD_BATCH_TTL_MS, quickAddResultSchema, type QuickAddResult } from '../../shared/quick-add.js';
import { HttpError } from '../http.js';
import type { Db } from '../supabase.js';

const UNIQUE_VIOLATION = '23505';
export const CLAIM_STALE_MS = 70_000;
const WAIT_MS = 50_000;
const POLL_MS = 500;

export type Claim = { kind: 'claimed'; id: string } | { kind: 'answered'; result: QuickAddResult };

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function storedResult(value: unknown): QuickAddResult | null {
  const parsed = quickAddResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export async function claimRequest(db: Db, userId: string, requestId: string, { waitMs = WAIT_MS } = {}): Promise<Claim> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const id = randomUUID();
    const { error } = await db.from('quick_add_batches').insert({ id, user_id: userId, request_id: requestId });
    if (!error) return { kind: 'claimed', id };
    if (error.code !== UNIQUE_VIOLATION) throw error;

    const { data: first, error: readError } = await db.from('quick_add_batches')
      .select('id, result, created_at').eq('user_id', userId).eq('request_id', requestId).maybeSingle();
    if (readError) throw readError;
    if (!first) continue;
    if (first.result) {
      const result = storedResult(first.result);
      if (!result) throw new Error('A stored quick-add result doesn’t match its schema');
      return { kind: 'answered', result };
    }
    if (Date.now() - new Date(first.created_at).getTime() > CLAIM_STALE_MS) {
      const { error: dropError } = await unclaimed(db, userId, first.id);
      if (dropError) throw dropError;
      continue;
    }
    if (Date.now() >= deadline) throw new HttpError(503, 'Still adding that one. Try again in a minute.');
    await pause(POLL_MS);
  }
}

const unclaimed = (db: Db, userId: string, id: string) => db.from('quick_add_batches').delete().eq('id', id).eq('user_id', userId).is('result', null);

export async function releaseClaim(db: Db, userId: string, id: string): Promise<void> {
  const { error } = await unclaimed(db, userId, id);
  if (error) console.error('[quick-add] couldn’t release a request id', error);
}

export async function saveBatch(db: Db, userId: string, claim: string | null, result: QuickAddResult): Promise<QuickAddResult> {
  const id = claim ?? randomUUID();
  const stored = { ...result, undoId: id };
  const { error } = claim
    ? await db.from('quick_add_batches').update({ result: stored }).eq('id', id).eq('user_id', userId)
    : await db.from('quick_add_batches').insert({ id, user_id: userId, result: stored });
  const cutoff = new Date(Date.now() - QUICK_ADD_BATCH_TTL_MS).toISOString();
  const { error: sweepError } = await db.from('quick_add_batches').delete().eq('user_id', userId).lt('created_at', cutoff);
  if (sweepError) console.error('[quick-add] couldn’t clear old batches', sweepError);
  if (error) {
    console.error('[quick-add] couldn’t save the batch for Undo', error);
    return result;
  }
  return stored;
}
