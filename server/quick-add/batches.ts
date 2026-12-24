import { randomUUID } from 'node:crypto';
import { QUICK_ADD_BATCH_KEEP_MS, quickAddResultSchema, type QuickAddResult } from '../../shared/quick-add.js';
import { HttpError } from '../http.js';
import type { Db } from '../supabase.js';

const UNIQUE_VIOLATION = '23505';
export const CLAIM_STALE_MS = 70_000;
const WAIT_MS = 50_000;
const POLL_MS = 500;
const TAKEOVER_MS = 10_000;

export type Claim = { kind: 'claimed'; id: string } | { kind: 'answered'; result: QuickAddResult };

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function storedResult(value: unknown): QuickAddResult | null {
  const parsed = quickAddResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const STILL_ADDING = 'Still adding that one. Try again in a minute.';
const MAYBE_ADDED = 'That one may already be on your calendar, so it wasn’t added again. Check before you send it again.';

export async function claimRequest(db: Db, userId: string, requestId: string, { waitMs = WAIT_MS } = {}): Promise<Claim> {
  const began = Date.now();
  const deadline = began + waitMs;
  for (;;) {
    const id = randomUUID();
    const { error } = await db.from('quick_add_batches').insert({ id, user_id: userId, request_id: requestId });
    if (!error) return { kind: 'claimed', id };
    if (error.code !== UNIQUE_VIOLATION) throw error;

    const { data: first, error: readError } = await db.from('quick_add_batches')
      .select('id, result, started_at, created_at').eq('user_id', userId).eq('request_id', requestId).maybeSingle();
    if (readError) throw readError;
    if (!first) continue;
    if (first.result) {
      const result = storedResult(first.result);
      if (!result) throw new HttpError(409, MAYBE_ADDED);
      return { kind: 'answered', result };
    }
    if (Date.now() - new Date(first.created_at).getTime() > CLAIM_STALE_MS) {
      if (first.started_at) throw new HttpError(409, MAYBE_ADDED);
      if (Date.now() - began > TAKEOVER_MS) throw new HttpError(503, STILL_ADDING);
      const { error: dropError } = await unclaimed(db, userId, first.id);
      if (dropError) throw dropError;
      continue;
    }
    if (Date.now() >= deadline) throw new HttpError(503, STILL_ADDING);
    await pause(POLL_MS);
  }
}

const unclaimed = (db: Db, userId: string, id: string) => db.from('quick_add_batches').delete().eq('id', id).eq('user_id', userId).is('result', null);

export async function startClaim(db: Db, userId: string, id: string): Promise<void> {
  const { error } = await db.from('quick_add_batches').update({ started_at: new Date().toISOString() }).eq('id', id).eq('user_id', userId);
  if (error) throw error;
}

export async function releaseClaim(db: Db, userId: string, id: string): Promise<void> {
  const { error } = await unclaimed(db, userId, id);
  if (error) console.error('[quick-add] couldn’t release a request id', error);
}

export async function sweepBatches(db: Db, userId?: string): Promise<void> {
  const cutoff = new Date(Date.now() - QUICK_ADD_BATCH_KEEP_MS).toISOString();
  const old = db.from('quick_add_batches').delete().lt('created_at', cutoff);
  const { error } = await (userId ? old.eq('user_id', userId) : old);
  if (error) console.error('[quick-add] couldn’t clear old batches', error);
}

export async function saveBatch(db: Db, userId: string, claim: string | null, result: QuickAddResult): Promise<QuickAddResult> {
  const id = claim ?? randomUUID();
  const stored = { ...result, undoId: id, savedAt: new Date().toISOString() };
  const save = () => claim
    ? db.from('quick_add_batches').update({ result: stored }).eq('id', id).eq('user_id', userId)
    : db.from('quick_add_batches').insert({ id, user_id: userId, result: stored });
  let { error } = await save();
  if (error) ({ error } = await save());
  await sweepBatches(db, userId);
  if (error) {
    console.error('[quick-add] couldn’t save the batch for Undo', error);
    return result;
  }
  return stored;
}
