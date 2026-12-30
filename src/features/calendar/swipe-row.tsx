import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from 'react';
import { reducedMotion } from '../../lib/use-media-query';

const REACH = 96;
const LOOSE = 84;
const FARTHEST = 100;
const SLOP = 10;
const CHECK_MS = 200;
const HOME_MS = 320;
const RETREAT_MS = 200;
const CHECK = 'M9 23C13 25.5 16 29.5 18 34.5C22.5 22 30 11 39 4.5';

type Swipe = { undoing: boolean; armed: boolean; marked: boolean };
type Touch = { id: number; x: number; y: number; mode: 'unknown' | 'swipe' | 'scroll'; undoing: boolean; pulled: number };

export function slideFor(pulled: number): number {
  if (pulled <= LOOSE) return Math.max(0, pulled);
  return Math.min(FARTHEST, LOOSE + (pulled - LOOSE) * 0.2);
}

export function SwipeRow({ as: Row = 'div', className, style, itemId, itemKey, done, onSwipe, children }: {
  as?: 'div' | 'li';
  className: string;
  style: CSSProperties;
  itemId: string;
  itemKey: string;
  done: boolean;
  onSwipe: (done: boolean) => void;
  children: ReactNode;
}) {
  const row = useRef<HTMLDivElement & HTMLLIElement>(null);
  const touch = useRef<Touch | null>(null);
  const frame = useRef(0);
  const latestDone = useRef(done);
  const [swipe, setSwipe] = useState<Swipe | null>(null);
  useLayoutEffect(() => {
    latestDone.current = done;
  }, [done]);
  useLayoutEffect(() => () => cancelAnimationFrame(frame.current), []);

  const place = (slide: number, share: number) => {
    row.current?.style.setProperty('--slide', `${slide}`);
    row.current?.style.setProperty('--drawn', `${share * 100}%`);
  };
  const slideHome = (t: Touch, wait: number, ms: number) => {
    const slide = slideFor(t.pulled);
    const share = Math.min(1, t.pulled / REACH);
    const began = performance.now() + wait;
    const step = (now: number) => {
      const left = reducedMotion() ? 0 : (1 - Math.min(1, Math.max(0, now - began) / ms)) ** 3;
      place(slide * left, share * left);
      if (left > 0) frame.current = requestAnimationFrame(step);
      else setSwipe(null);
    };
    frame.current = requestAnimationFrame(step);
  };

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length > 1) return;
    cancelAnimationFrame(frame.current);
    setSwipe(null);
    touch.current = { id: e.touches[0].identifier, x: e.touches[0].clientX, y: e.touches[0].clientY, mode: 'unknown', undoing: done, pulled: 0 };
  };
  const onTouchMove = (e: TouchEvent) => {
    const t = touch.current;
    const finger = Array.from(e.touches).find((f) => f.identifier === t?.id);
    if (!t || !finger) return;
    const x = finger.clientX - t.x;
    const y = finger.clientY - t.y;
    if (t.mode === 'unknown' && Math.max(Math.abs(x), Math.abs(y)) > SLOP) {
      t.mode = Math.abs(x) > Math.abs(y) && x > 0 ? 'swipe' : 'scroll';
      if (t.mode === 'swipe') {
        t.undoing = done;
        setSwipe({ undoing: done, armed: false, marked: false });
      }
    }
    if (t.mode !== 'swipe') return;
    t.pulled = Math.max(0, x);
    place(slideFor(t.pulled), Math.min(1, t.pulled / REACH));
    const armed = t.pulled >= REACH;
    setSwipe((s) => (s && s.armed !== armed ? { ...s, armed } : s));
  };
  const end = (e: TouchEvent, letGo: boolean) => {
    const t = touch.current;
    if (t?.mode === 'swipe') e.stopPropagation();
    if (Array.from(e.touches).some((f) => f.identifier === t?.id)) return;
    touch.current = null;
    if (t?.mode !== 'swipe') return;
    if (letGo && t.pulled >= REACH && latestDone.current === t.undoing) onSwipe(!t.undoing);
    const marked = letGo && t.pulled >= REACH && latestDone.current !== t.undoing;
    setSwipe((s) => s && { ...s, armed: false, marked });
    slideHome(t, marked ? CHECK_MS : 0, marked ? HOME_MS : RETREAT_MS);
  };

  const looksDone = swipe?.armed ? !swipe.undoing : done;
  return (
    <Row
      ref={row}
      className={`${className}${looksDone ? ' done' : ''}${swipe ? ` swiping${swipe.undoing ? ' undoing' : ''}${swipe.armed ? ' armed' : ''}${swipe.marked ? ' marked' : ''}` : ''}`}
      style={style}
      data-item-id={itemId}
      data-item-key={itemKey}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={(e) => end(e, true)}
      onTouchCancel={(e) => end(e, false)}
    >
      {swipe && (
        <span className="swipe-space" aria-hidden="true">
          <span className="swipe-check">
            <svg viewBox="0 0 44 44"><path className="dots" d={CHECK} /><path className="check" pathLength="1" d={CHECK} /></svg>
            <span className="swipe-word">{swipe.undoing ? 'Not done' : 'Done'}</span>
          </span>
        </span>
      )}
      {children}
    </Row>
  );
}
