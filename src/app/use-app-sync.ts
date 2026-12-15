import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { notifyDataChanged, useDataChanged } from '../lib/data-events';
import { supabase } from '../lib/supabase';

/** On app open: background Canvas sync if the last one is over 6 hours old (the server decides). */
export function useSyncOnOpen(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    api<{ skipped?: boolean }>('/api/canvas-sync', { ifStale: true })
      .then((r) => !r.skipped && notifyDataChanged())
      .catch((e) => console.warn('Background Canvas sync failed', e));
  }, [signedIn]);
}

export function usePendingReviewCount(signedIn: boolean): number {
  const [count, setCount] = useState(0);
  const load = useCallback(async () => {
    if (!signedIn) return;
    const { count: n } = await supabase.from('review_items').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    setCount(n ?? 0);
  }, [signedIn]);
  useEffect(() => void load(), [load]);
  useDataChanged(load);
  return count;
}
