import { useCallback, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { ERASER_SVG } from '../../lib/erase';
import { useMediaQuery } from '../../lib/use-media-query';

const SWIPE_SHARE = 0.33;
const MAX_SWIPE_PX = 140;
const NUDGED_KEY = 'penciled-inbox-nudged';
const CHECK = 'M5 22C9 24 13 28 16 33C21 22 29 12 39 6';
const HIGHLIGHTER = 'M4 9C30 5 65 12 98 6M97 21C70 25 35 18 9 25M3 41C35 35 68 43 98 36M96 51C66 56 34 49 7 54';

const Check = () => <svg className="approve-check" viewBox="0 0 44 40" aria-hidden><path d={CHECK} pathLength={1} /></svg>;
const Eraser = () => <span className="swipe-eraser" aria-hidden dangerouslySetInnerHTML={{ __html: ERASER_SVG }} />;
const Arrow = () => (
  <span className="swipe-arrow">
    <svg className="shaft" viewBox="0 0 100 14" preserveAspectRatio="none"><path d="M1 7C18 5 34 9 52 7S84 5 100 7" /></svg>
    <svg className="head" viewBox="0 0 14 14"><path d="M12 2C9 4 5 6 1.5 7.2C5 9 8 11 11 13" /></svg>
  </span>
);

export function SwipeLegend() {
  const mouse = useMediaQuery('(hover: hover) and (pointer: fine)');
  return (
    <p className="swipe-legend" aria-hidden>
      <span className="reject"><Arrow />Reject<Eraser /></span>
      <span className="how">{mouse ? 'drag' : 'swipe'}</span>
      <span className="approve"><Check />Approve<Arrow /></span>
    </p>
  );
}

export function SwipeUnder() {
  return (
    <div className="review-under" aria-hidden>
      <span className="ok">
        <svg className="highlighter" viewBox="0 0 100 60" preserveAspectRatio="none"><path d={HIGHLIGHTER} /></svg>
        <span className="stamp"><Check /><span><small>Let go to </small>Approve</span></span>
      </span>
      <span className="no"><span className="stamp"><span><small>Let go to </small>Reject</span></span></span>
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
  const reach = () => Math.min(card.current!.offsetWidth * SWIPE_SHARE, MAX_SWIPE_PX);
  const setPull = (px: number) => {
    pull.current = px;
    const item = card.current!.parentElement!;
    const done = Math.min(1, Math.abs(px) / reach());
    item.style.setProperty('--dx', `${px}px`);
    item.style.setProperty('--approving', String(px > 0 ? done : 0));
    item.style.setProperty('--rejecting', String(px < 0 ? done : 0));
    item.classList.toggle('swiping', px !== 0);
    item.classList.toggle('swipe-ok', px > 0);
    item.classList.toggle('swipe-no', px < 0);
    item.classList.toggle('armed', done === 1);
  };
  const onPointerDown = (e: PointerEvent) => {
    start.current = null;
    if (disabled || !e.isPrimary || e.button || e.ctrlKey || (e.target as Element).closest('button, input, select, .review-editor')) return;
    if (nudge) onNudged();
    start.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, swiping: false };
  };
  const onPointerCancel = (e: PointerEvent) => {
    if (start.current?.pointer !== e.pointerId) return;
    start.current = null;
    setPull(0);
  };
  const onPointerMove = (e: PointerEvent) => {
    const from = start.current;
    if (from?.pointer !== e.pointerId) return;
    if (!(e.buttons & 1)) return onPointerCancel(e);
    const x = e.clientX - from.x;
    const y = e.clientY - from.y;
    if (!from.swiping) {
      if (Math.max(Math.abs(x), Math.abs(y)) <= 10) return;
      if (Math.abs(x) <= Math.abs(y)) return void (start.current = null);
      from.swiping = true;
      card.current!.setPointerCapture(e.pointerId);
    }
    setPull(x);
  };
  const onPointerUp = (e: PointerEvent) => {
    if (start.current?.pointer !== e.pointerId) return;
    start.current = null;
    if (!disabled && Math.abs(pull.current) >= reach()) return onSwipe(pull.current > 0 ? 1 : -1, card.current!);
    setPull(0);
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
