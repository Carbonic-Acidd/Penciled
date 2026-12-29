import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { onDataChanges } from '../lib/data-changes';
import { notifyDataChanged, useDataChanged } from '../lib/data-events';
import { isOnline, onBackOnline } from '../lib/online';
import { saveWaitingMarks } from '../lib/save-done';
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
 * reloads when it comes back into view (a sleeping phone or laptop can miss Realtime messages) or back online.
 */
export function useLiveRefresh(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return;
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
    const offChanges = onDataChanges(supabase, userId, changed);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    // Back online: what's on screen may be the saved copy, so fetch it fresh.
    const offBack = onBackOnline(notifyDataChanged);
    return () => {
      offBack();
      window.clearTimeout(timer);
      offChanges();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [userId]);
}

export function useSaveWaitingMarks(isLoaded: boolean) {
  useEffect(() => {
    if (!isLoaded) return;
    const save = () => void (isOnline() && document.visibilityState === 'visible' && saveWaitingMarks());
    save();
    document.addEventListener('visibilitychange', save);
    const offBack = onBackOnline(() => void saveWaitingMarks());
    return () => {
      offBack();
      document.removeEventListener('visibilitychange', save);
    };
  }, [isLoaded]);
}

/** A tab or Home Screen app hidden at least this long counts as re-opened (shorter is plain tab switching). */
const REOPEN_AFTER_MS = 30 * 60_000;

/**
 * Pending Inbox items, plus `news` for the Inbox notice: how many arrived since the last check (`isNew`), or, when
 * the app opens or comes back after REOPEN_AFTER_MS hidden, a reminder of how many are waiting.
 */
export function usePendingReviewCount(userId: string | undefined) {
  const [count, setCount] = useState(0);
  const [news, setNews] = useState<{ count: number; isNew: boolean; id: number } | null>(null);
  const last = useRef<number | null>(null);
  const remind = useRef(true);
  const user = useRef(userId);
  useEffect(() => {
    user.current = userId;
    remind.current = true;
    last.current = null;
    setCount(0);
    setNews(null);
  }, [userId]);
  const load = useCallback(async () => {
    if (!userId) return;
    const { count: n, error } = await supabase.from('review_items').select('id', { count: 'exact', head: true }).eq('status', 'pending');
    if (error || user.current !== userId) return;
    const next = n ?? 0;
    if (remind.current) {
      remind.current = false;
      if (next > 0) setNews({ count: next, isNew: false, id: Date.now() });
    } else if (last.current !== null && next > last.current) setNews({ count: next - last.current, isNew: true, id: Date.now() });
    last.current = next;
    setCount(next);
  }, [userId]);
  useEffect(() => void load(), [load]);
  useDataChanged(load);
  useEffect(() => {
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= REOPEN_AFTER_MS) {
        hiddenAt = 0;
        remind.current = true;
        void load();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [load]);
  const clearNews = useCallback(() => setNews(null), []);
  return { count, news, clearNews };
}
