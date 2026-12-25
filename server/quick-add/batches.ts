import { randomUUID } from 'node:crypto';
import { QUICK_ADD_BATCH_KEEP_MS, type QuickAddResult } from '../../shared/quick-add.js';
import type { Db } from '../supabase.js';

export async function sweepBatches(db: Db, userId?: string): Promise<void> {
  const cutoff = new Date(Date.now() - QUICK_ADD_BATCH_KEEP_MS).toISOString();
  const old = db.from('quick_add_batches').delete().lt('created_at', cutoff);
  const { error } = await (userId ? old.eq('user_id', userId) : old);
  if (error) console.error('[quick-add] couldn’t clear old batches', error);
}

export async function saveBatch(db: Db, userId: string, result: QuickAddResult): Promise<QuickAddResult> {
  const id = randomUUID();
  const stored = { ...result, undoId: id, savedAt: new Date().toISOString() };
  const save = () => db.from('quick_add_batches').insert({ id, user_id: userId, result: stored });
  let { error } = await save();
  if (error) ({ error } = await save());
  await sweepBatches(db, userId);
  if (error) {
    console.error('[quick-add] couldn’t save the batch for Undo', error);
    return result;
  }
  return stored;
}
