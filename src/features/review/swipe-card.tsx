import { useCallback, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ERASER_SVG } from '../../lib/erase';

const SWIPE_SHARE = 0.33;
const MAX_SWIPE_PX = 140;
const SLOP_PX = 10;
const NUDGED_KEY = 'penciled-inbox-nudged';
const CHECK = 'M5 22C9 24 13 28 16 33C21 22 29 12 39 6';
const HIGHLIGHTER = 'M4 9C30 5 65 12 98 6M97 21C70 25 35 18 9 25M3 41C35 35 68 43 98 36M96 51C66 56 34 49 7 54';

const Check = () => <svg className="approve-check" viewBox="0 0 44 40" aria-hidden><path d={CHECK} pathLength={1} /></svg>;
const Eraser = () => <span className="swipe-eraser" aria-hidden dangerouslySetInnerHTML={{ __html: ERASER_SVG }} />;
const Arrow = () => <svg className="swipe-arrow" viewBox="0 0 26 14" aria-hidden><path d="M25 6.5C18 8 11 6 2 7.2M7.5 1.8C5.5 4 4 5.8 1.8 7.2C4.2 8.6 6 10 8 12.4" /></svg>;

export const SwipeLegend = () => (
  <p className="swipe-legend" aria-hidden>
    <span className="reject"><Arrow />Reject</span>
    <span className="approve">Approve<Arrow /></span>
  </p>
);

export function SwipeUnder() {
  return (
    <div className="review-under" aria-hidden>
      <span className="ok">
        <svg className="highlighter" viewBox="0 0 100 60" preserveAspectRatio="none"><path d={HIGHLIGHTER} /></svg>
        <span className="stamp"><Check />Approve</span>
      </span>
      <span className="no"><span className="stamp">Reject</span></span>
    </div>
  );
}

export const RubOut = ({ children }: { children: ReactNode }) => <span className="rub"><span className="words">{children}</span><Eraser /></span>;

export function useFirstNudge(firstId: string | undefined) {
  const [waiting, setWaiting] = useState(() => !localStorage.getItem(NUDGED_KEY));
  const [target, setTarget] = useState(firstId);
  if (!target && firstId) setTarget(firstId);
  const onNudged = useCallback(() => {
    localStorage.setItem(NUDGED_KEY, '1');
    setWaiting(false);
  }, []);
  return { nudge: waiting ? target : undefined, onNudged };
}

type SwipeCardProps = {
  className: string;
  disabled: boolean;
  nudge: boolean;
  onNudged: () => void;
  onSwipe: (dir: 1 | -1, card: HTMLElement) => void;
  children: ReactNode;
};

export function SwipeCard({ className, disabled, nudge, onNudged, onSwipe, children }: SwipeCardProps) {
  const card = useRef<HTMLElement>(null);
  const start = useRef<{ pointer: number; x: number; y: number; swiping: boolean } | null>(null);
  const pull = useRef(0);
  const reach = useRef(MAX_SWIPE_PX);
  const setPull = (px: number) => {
    pull.current = px;
    const item = card.current!.parentElement!;
    item.style.setProperty('--pull', String(px));
    item.classList.toggle('armed', Math.abs(px) >= reach.current);
  };
  const beginSwipe = (from: NonNullable<typeof start.current>, x: number) => {
    const el = card.current!;
    const shownAt = new DOMMatrix(getComputedStyle(el).transform).m41;
    reach.current = Math.min(el.offsetWidth * SWIPE_SHARE, MAX_SWIPE_PX);
    from.swiping = true;
    from.x += Math.sign(x - from.x) * SLOP_PX - shownAt;
    el.setPointerCapture(from.pointer);
    el.parentElement!.style.setProperty('--reach', String(reach.current));
    el.parentElement!.classList.add('swiping');
    if (nudge) onNudged();
  };
  const putBack = () => {
    start.current = null;
    card.current!.parentElement!.classList.remove('swiping');
    setPull(0);
  };
  const onPointerDown = (e: PointerEvent) => {
    if (!e.isPrimary) return;
    start.current = null;
    if (disabled || e.button || e.ctrlKey || (e.target as Element).closest('button, input, select, .review-editor')) return;
    start.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, swiping: false };
  };
  const onPointerCancel = (e: PointerEvent) => {
    if (start.current?.pointer === e.pointerId) putBack();
  };
  const onPointerMove = (e: PointerEvent) => {
    const from = start.current;
    if (from?.pointer !== e.pointerId) return;
    if (!(e.buttons & 1)) return putBack();
    if (!from.swiping) {
      const x = Math.abs(e.clientX - from.x);
      const y = Math.abs(e.clientY - from.y);
      if (Math.max(x, y) <= SLOP_PX) return;
      if (x <= y) return void (start.current = null);
      beginSwipe(from, e.clientX);
    }
    setPull(e.clientX - from.x);
  };
  const onPointerUp = (e: PointerEvent) => {
    if (start.current?.pointer !== e.pointerId) return;
    if (disabled || Math.abs(pull.current) < reach.current) return putBack();
    start.current = null;
    onSwipe(pull.current > 0 ? 1 : -1, card.current!);
  };
  return (
    <article
      ref={card}
      className={`${className}${nudge ? ' nudge' : ''}`}
      onAnimationEnd={(e) => e.animationName === 'swipe-nudge' && onNudged()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {children}
    </article>
  );
}
