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
 * Shows changes made on another device: Supabase Realtime announces row changes as they happen, and the tab also
 * reloads when it comes back into view (a sleeping phone or laptop can miss Realtime messages).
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
    // A sync or a series edit changes many rows at once: one reload after the burst.
    let timer: number | undefined;
    const changed = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(notifyDataChanged, 300);
    };
    const channel = supabase
      .channel('data-changes')
      .on('postgres_changes', { event: '*', schema: 'public' }, changed)
      .subscribe();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearTimeout(timer);
      void supabase.removeChannel(channel);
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
