import type { QuickAddItem, QuickAddPlan, QuickAddUndo } from '../../shared/quick-add.js';
import type { Db } from '../supabase.js';
import type { Snapshot } from './context.js';

export async function execute(db: Db, userId: string, plans: QuickAddPlan[], snap: Snapshot): Promise<{ items: QuickAddItem[]; undo: QuickAddUndo[] }> {
  void db;
  void userId;
  void plans;
  void snap;
  throw new Error('not built');
}
