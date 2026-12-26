import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { notifyDataChanged, useDataChanged } from '../lib/data-events';
import { onBackOnline } from '../lib/online';
import { db } from '../lib/db';

/** On app open: background Canvas sync if the last one is over 6 hours old (the server decides). */
export function useSyncOnOpen(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    api<{ skipped?: boolean }>('/api/canvas-sync', { ifStale: true })
      .then((r) => !r.skipped && notifyDataChanged())
      .catch((e) => console.warn('Background Canvas sync failed', e));
  }, [signedIn]);
}

const PAUSE_MS = 60_000;

export function useLiveRefresh(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) return;
    let last = Date.now();
    let usedAt = Date.now();
    const refresh = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 5000) return;
      last = Date.now();
      notifyDataChanged();
    };
    const onUse = () => {
      const paused = Date.now() - usedAt > PAUSE_MS;
      usedAt = Date.now();
      if (paused) refresh();
    };
    const uses = ['pointermove', 'pointerdown', 'keydown'] as const;
    uses.forEach((use) => window.addEventListener(use, onUse, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    const offBack = onBackOnline(notifyDataChanged);
    return () => {
      offBack();
      uses.forEach((use) => window.removeEventListener(use, onUse, { capture: true }));
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [signedIn]);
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
    const { count: n, error } = await db.from('review_items').count().eq('status', 'pending');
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
