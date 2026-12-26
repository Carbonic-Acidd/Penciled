import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

const DECIDE_AFTER = 10;
const FULL_PULL = 72;
const MOST = 110;
const HELD_AT = 56;
const SLIDE_MS = 260;
const SHOWN_AT_LEAST_MS = 700;
const SHOWN_AT_MOST_MS = 8000;

type Pull = 'pulling' | 'ready' | 'refreshing' | 'closing';

export const pulledBy = (finger: number) => MOST * (1 - Math.exp(-Math.max(0, finger) / MOST));

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function usePullToRefresh(pageRef: RefObject<HTMLElement | null>, enabled: boolean, refresh: () => Promise<unknown>) {
  const reload = useRef(refresh);
  useLayoutEffect(() => {
    reload.current = refresh;
  });
  useEffect(() => {
    const page = pageRef.current;
    if (!enabled || !page) return;
    let from: { x: number; y: number } | null = null;
    let live = true;
    let touched: AbortController | undefined;
    const show = (pull: Pull, pulled: number) => {
      page.dataset.pull = pull;
      page.style.setProperty('--pulled', String(pulled));
      page.style.setProperty('--drawn', String(Math.min(1, pulled / FULL_PULL)));
    };
    const clear = () => {
      delete page.dataset.pull;
      page.style.removeProperty('--pulled');
      page.style.removeProperty('--drawn');
    };
    const close = async () => {
      show('closing', 0);
      await wait(SLIDE_MS);
      if (live && page.dataset.pull === 'closing') clear();
    };
    const start = (e: TouchEvent) => {
      if (page.dataset.pull === 'refreshing') return;
      if (e.touches.length > 1) return void cancel();
      if (window.scrollY > 0 || !(e.target instanceof Element) || e.target.closest('.menu-panel')) return;
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      touched?.abort();
      touched = new AbortController();
      const { signal } = touched;
      e.target.addEventListener('touchmove', (moved) => move(moved as TouchEvent), { passive: true, signal });
      e.target.addEventListener('touchend', () => void end(), { signal });
      e.target.addEventListener('touchcancel', cancel, { signal });
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const dx = e.touches[0].clientX - from.x;
      const dy = e.touches[0].clientY - from.y;
      const pulling = page.dataset.pull === 'pulling' || page.dataset.pull === 'ready';
      if (!pulling) {
        if (Math.hypot(dx, dy) < DECIDE_AFTER) return;
        if (dy < 2 * Math.abs(dx) || window.scrollY > 0) return letGo();
      }
      const pulled = pulledBy(dy - DECIDE_AFTER);
      show(pulled >= FULL_PULL ? 'ready' : 'pulling', pulled);
    };
    const letGo = () => {
      from = null;
      touched?.abort();
    };
    const cancel = () => {
      letGo();
      if (page.dataset.pull === 'pulling' || page.dataset.pull === 'ready') void close();
    };
    const end = async () => {
      if (page.dataset.pull !== 'ready') return cancel();
      letGo();
      show('refreshing', HELD_AT);
      await Promise.all([Promise.race([reload.current(), wait(SHOWN_AT_MOST_MS)]), wait(SHOWN_AT_LEAST_MS)]);
      if (live) void close();
    };
    page.addEventListener('touchstart', start, { passive: true });
    return () => {
      live = false;
      letGo();
      clear();
      page.removeEventListener('touchstart', start);
    };
  }, [pageRef, enabled]);
}

export function PullMark() {
  return (
    <div className="pull-mark" aria-hidden>
      <svg viewBox="0 0 72 24">
        <path d="M3 18c10-1 20-4 30-6s9 1 4 5c-3 3 1 3 8 1s16-5 24-6" />
      </svg>
    </div>
  );
}
