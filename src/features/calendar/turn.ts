import { useLayoutEffect, useRef } from 'react';
import { visibleRange, type View } from './range';

/**
 * Turning the calendar: when the period changes (←/→, swipe, Today) or the view does (Month/Week/Day), the new grid
 * and title slide in from the way you went, so it's clear you moved forward, back, in or out. Only the incoming content
 * moves, on the compositor for 240ms; nothing waits for it and taps go through at once.
 */
export type TurnDirection = 'next' | 'prev' | 'in' | 'out';

const DEPTH: Record<View, number> = { month: 0, week: 1, day: 2 };

/** What has to change for the calendar to turn: the month shown, or the first day of a week or day view. */
export function turnKey(view: View, anchor: string): string {
  return view === 'month' ? `month|${anchor.slice(0, 7)}` : `${view}|${visibleRange(view, anchor).from}`;
}

/** Which way the calendar went from one key to the next; null when it didn't move (or there was no previous key). */
export function turnDirection(prev: string | null, next: string): TurnDirection | null {
  if (!prev || prev === next) return null;
  const [pv, pd] = prev.split('|') as [View, string];
  const [nv, nd] = next.split('|') as [View, string];
  if (pv !== nv) return DEPTH[nv] > DEPTH[pv] ? 'in' : 'out';
  return nd > pd ? 'next' : 'prev';
}

export type TurnMotion = { body: Keyframe[]; title: Keyframe[]; duration: number; titleDuration: number; easing: string };

/**
 * Keyframes for the incoming grid and title: a short glide from the side you're heading to; zooming in grows from a
 * little smaller, out shrinks from a little bigger. Each ends on no transform, so the element is left as laid out.
 */
export function turnMotion(dir: TurnDirection): TurnMotion {
  const sign = dir === 'next' ? 1 : -1;
  const across = dir === 'next' || dir === 'prev';
  return {
    body: across
      ? [{ transform: `translateX(${sign * 28}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }]
      : [{ transform: `scale(${dir === 'in' ? 0.96 : 1.04})`, opacity: 0 }, { transform: 'none', opacity: 1 }],
    title: [{ transform: across ? `translateX(${sign * 14}px)` : `translateY(${dir === 'in' ? 6 : -6}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
    duration: 240,
    titleDuration: 200,
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', // --ease
  };
}

const REDUCED = '(prefers-reduced-motion: reduce)';

/** Plays the turn on the given elements, cancelling a turn still running on them (quick repeated presses). */
export function playTurn(body: Element[], title: Element | null, dir: TurnDirection): Animation[] {
  if (typeof matchMedia !== 'undefined' && matchMedia(REDUCED).matches) return [];
  const m = turnMotion(dir);
  const run = (el: Element, frames: Keyframe[], duration: number) => {
    if (typeof el.animate !== 'function') return [];
    el.getAnimations().filter((a) => a.id === 'turn').forEach((a) => a.cancel());
    const a = el.animate(frames, { duration, easing: m.easing });
    a.id = 'turn';
    return [a];
  };
  return [...body.flatMap((el) => run(el, m.body, m.duration)), ...(title ? run(title, m.title, m.titleDuration) : [])];
}

/**
 * While a turn runs the page clips sideways (.turning), so a grid sliding in from the right never sticks out past the
 * screen (iOS would let a quick second swipe pan the page; a laptop would flash a scrollbar). Off again once no turn is left.
 */
export function clipWhileTurning(page: Element, turns: Animation[]): void {
  if (!turns.length) return;
  page.classList.add('turning');
  // A quicker second turn cancels these (settling them early), so only the last one left takes the clip off.
  void Promise.allSettled(turns.map((a) => a.finished)).then(() => {
    if (!page.getAnimations({ subtree: true }).some((a) => a.id === 'turn' && a.playState === 'running')) page.classList.remove('turning');
  });
}

/**
 * Turns the calendar page whenever the period or view changes after the first draw. Put pageRef on the page (its
 * direct .month/.hg/.agenda/.week/.day-view children move; Due soon and the header stay still) and titleRef on the title.
 * `ready`: the page is on screen (false while the profile loads).
 */
export function useTurn(view: View, anchor: string, ready: boolean) {
  const pageRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const shown = useRef<string | null>(null);
  const key = turnKey(view, anchor);
  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!ready || !page) return;
    const dir = turnDirection(shown.current, key);
    shown.current = key;
    if (!dir) return;
    const body = [...page.querySelectorAll(':scope > .month, :scope > .hg, :scope > .agenda, :scope > .week, :scope > .day-view')];
    clipWhileTurning(page, playTurn(body, titleRef.current, dir));
  }, [key, ready]);
  return { pageRef, titleRef };
}
