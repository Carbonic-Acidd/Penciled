import { useCallback, useEffect, useRef, useState } from 'react';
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

/**
 * Shows changes made on another device: reloads when the tab comes back into view and every minute while it is visible.
 * shortcut: polling, not Supabase Realtime (that needs a publication migration); switch if a minute's delay is too slow.
 */
export function useLiveRefresh(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    let last = Date.now();
    const refresh = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 5000) return;
      last = Date.now();
      notifyDataChanged();
    };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [signedIn]);
}

/** Pending Inbox items, and how many arrived since the last check (`news`; 0 on the first load, so opening the app is quiet). */
export function usePendingReviewCount(signedIn: boolean) {
  const [count, setCount] = useState(0);
  const [news, setNews] = useState<{ added: number; id: number } | null>(null);
  const last = useRef<number | null>(null);
  const load = useCallback(async () => {
    if (!signedIn) return;
    const { count: n, error } = await supabase.from('review_items').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    if (error) return;
    const next = n ?? 0;
    if (last.current !== null && next > last.current) setNews({ added: next - last.current, id: Date.now() });
    last.current = next;
    setCount(next);
  }, [signedIn]);
  useEffect(() => void load(), [load]);
  useDataChanged(load);
  const clearNews = useCallback(() => setNews(null), []);
  return { count, news, clearNews };
}
