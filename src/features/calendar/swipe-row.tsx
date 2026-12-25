import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type TouchEvent } from 'react';
import { LogoMark } from '../../components/logo-mark';
import { ERASER_SVG } from '../../lib/erase';
import { reducedMotion } from '../../lib/use-media-query';

const REACH = 0.32;
const SLOP = 10;
const RETREAT_MS = 180;
const LIFT_MS = 160;
const STRIKE_HEIGHT = 0.58;

type Line = { x: number; y: number; width: number };
type Swipe = { undoing: boolean; armed: boolean; lifting: boolean };
type Touch = { x: number; y: number; mode: 'unknown' | 'swipe' | 'scroll'; undoing: boolean; lines: Line[]; share: number };

export function tipAt(lines: Line[], share: number): { x: number; y: number } {
  let left = share * lines.reduce((sum, l) => sum + l.width, 0);
  for (const l of lines) {
    if (left <= l.width) return { x: l.x + left, y: l.y };
    left -= l.width;
  }
  const last = lines[lines.length - 1];
  return { x: last.x + last.width, y: last.y };
}

function titleLines(row: HTMLElement): Line[] {
  const box = row.getBoundingClientRect();
  return [...row.querySelector('.ink')!.getClientRects()].map((r) => ({ x: r.left - box.left, y: r.top - box.top + r.height * STRIKE_HEIGHT, width: r.width }));
}

export function SwipeRow({ className, style, itemId, done, onSwipe, children }: {
  className: string;
  style: CSSProperties;
  itemId: string;
  done: boolean;
  onSwipe: (done: boolean) => void;
  children: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const touch = useRef<Touch | null>(null);
  const frame = useRef(0);
  const lift = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latestDone = useRef(done);
  const [swipe, setSwipe] = useState<Swipe | null>(null);
  useLayoutEffect(() => {
    latestDone.current = done;
  }, [done]);
  const settleNow = () => {
    cancelAnimationFrame(frame.current);
    clearTimeout(lift.current);
    setSwipe(null);
  };
  useLayoutEffect(() => () => {
    cancelAnimationFrame(frame.current);
    clearTimeout(lift.current);
  }, []);

  const draw = (t: Touch, share: number) => {
    t.share = share;
    const { x, y } = tipAt(t.lines, share);
    row.current?.style.setProperty('--drawn', `${share * 100}%`);
    row.current?.style.setProperty('--tip', `${x}px, ${y}px`);
  };
  const retreat = (t: Touch) => {
    setSwipe((s) => s && { ...s, armed: false });
    const from = t.share;
    const began = performance.now();
    const step = (now: number) => {
      const left = reducedMotion() ? 0 : Math.max(0, 1 - (now - began) / RETREAT_MS) ** 2;
      draw(t, from * left);
      if (left > 0) frame.current = requestAnimationFrame(step);
      else setSwipe(null);
    };
    frame.current = requestAnimationFrame(step);
  };

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length > 1) return;
    settleNow();
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, mode: 'unknown', undoing: done, lines: [], share: 0 };
  };
  const onTouchMove = (e: TouchEvent) => {
    const t = touch.current;
    if (!t) return;
    const x = e.touches[0].clientX - t.x;
    const y = e.touches[0].clientY - t.y;
    if (t.mode === 'unknown' && Math.max(Math.abs(x), Math.abs(y)) > SLOP) {
      t.mode = Math.abs(x) > Math.abs(y) && x > 0 ? 'swipe' : 'scroll';
      if (t.mode === 'swipe') {
        t.undoing = done;
        t.lines = titleLines(row.current!);
        setSwipe({ undoing: done, armed: false, lifting: false });
      }
    }
    if (t.mode !== 'swipe') return;
    draw(t, Math.min(1, Math.max(0, x) / (row.current!.offsetWidth * REACH)));
    const armed = t.share === 1;
    setSwipe((s) => (s && s.armed !== armed ? { ...s, armed } : s));
  };
  const end = (e: TouchEvent, letGo: boolean) => {
    const t = touch.current;
    touch.current = null;
    if (t?.mode !== 'swipe') return;
    e.stopPropagation();
    if (!letGo || t.share < 1) return retreat(t);
    if (latestDone.current === t.undoing) onSwipe(!t.undoing);
    if (latestDone.current === t.undoing) return retreat(t);
    setSwipe((s) => s && { ...s, armed: false, lifting: true });
    lift.current = setTimeout(() => setSwipe(null), LIFT_MS);
  };

  const looksDone = swipe?.armed ? !swipe.undoing : done;
  return (
    <div
      ref={row}
      className={`${className}${looksDone ? ' done' : ''}${swipe ? ` swiping${swipe.undoing ? ' undoing' : ''}${swipe.armed ? ' armed' : ''}${swipe.lifting ? ' lifting' : ''}` : ''}`}
      style={style}
      data-item-id={itemId}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={(e) => end(e, true)}
      onTouchCancel={(e) => end(e, false)}
    >
      {children}
      {swipe && (
        <>
          <span className="swipe-word" aria-hidden="true">{swipe.undoing ? 'Not done' : 'Done'}</span>
          <span className="swipe-tool" aria-hidden="true">
            {swipe.undoing ? <span className="swipe-eraser" dangerouslySetInnerHTML={{ __html: ERASER_SVG }} /> : <span className="swipe-pencil"><LogoMark size={44} /></span>}
          </span>
        </>
      )}
    </div>
  );
}
