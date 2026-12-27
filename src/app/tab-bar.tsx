import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { Icon, type IconName } from '../components/icon';
import { Link, navigate } from '../lib/router';
import { spring } from '../lib/spring';

type TabItem = { to: string; label: string; icon: IconName; name: string | undefined; badge: ReactNode };
type Press = { pointer: number; x: number; y: number; lastX: number; wandered: boolean; held: boolean; timer: number };
type Finger = { over: number; at: number };

const SLOP_PX = 8;
const HOLD_MS = 220;
const LET_GO_ABOVE_PX = 56;

function fingerOn(bar: HTMLElement, x: number): Finger {
  const boxes = [...bar.querySelectorAll('.tab')].map((tab) => tab.getBoundingClientRect());
  const at = Math.max(0, Math.min(boxes.length - 1, (x - boxes[0].left) / boxes[0].width - 0.5));
  return { over: Math.round(at), at };
}

export function TabBar({ items, active }: { items: TabItem[]; active: number }) {
  const press = useRef<Press | null>(null);
  const justDropped = useRef(false);
  const [finger, setFinger] = useState<Finger | null>(null);
  const glide = spring(0.3);
  const lit = finger ? finger.over : active;

  useEffect(() => () => clearTimeout(press.current?.timer), []);

  function letGo() {
    clearTimeout(press.current?.timer);
    press.current = null;
    setFinger(null);
  }

  function pickUp(bar: HTMLElement, p: Press) {
    clearTimeout(p.timer);
    p.held = true;
    bar.setPointerCapture(p.pointer);
    follow(bar, p);
  }

  function follow(bar: HTMLElement, p: Press) {
    const now = fingerOn(bar, p.lastX);
    p.wandered ||= now.over !== active;
    setFinger(now);
  }

  function onPointerDown(e: PointerEvent<HTMLElement>) {
    justDropped.current = false;
    const plainPress = e.isPrimary && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey;
    if (!plainPress || active < 0) return;
    const bar = e.currentTarget;
    const p: Press = {
      pointer: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, wandered: false, held: false,
      timer: window.setTimeout(() => pickUp(bar, p), HOLD_MS),
    };
    press.current = p;
  }

  function onPointerMove(e: PointerEvent<HTMLElement>) {
    const p = press.current;
    if (p?.pointer !== e.pointerId) return;
    if (!e.buttons) return letGo();
    p.lastX = e.clientX;
    if (p.held) return follow(e.currentTarget, p);
    const across = Math.abs(e.clientX - p.x);
    const down = Math.abs(e.clientY - p.y);
    if (down > SLOP_PX && down > across) return letGo();
    if (across > SLOP_PX) pickUp(e.currentTarget, p);
  }

  function onPointerUp(e: PointerEvent<HTMLElement>) {
    const p = press.current;
    if (p?.pointer !== e.pointerId) return;
    const { to } = items[fingerOn(e.currentTarget, e.clientX).over];
    const pulledAway = e.clientY < e.currentTarget.getBoundingClientRect().top - LET_GO_ABOVE_PX;
    const cameBack = p.wandered && location.pathname === to;
    letGo();
    if (!p.held) return;
    justDropped.current = true;
    if (!pulledAway && !cameBack) navigate(to);
  }

  function onPointerCancel(e: PointerEvent<HTMLElement>) {
    if (press.current?.pointer === e.pointerId) letGo();
  }

  function onPointerLeave() {
    if (!press.current?.held) letGo();
  }

  function skipClickAfterDrop(e: MouseEvent) {
    const fromKeyboard = e.detail === 0;
    if (!justDropped.current || fromKeyboard) return;
    justDropped.current = false;
    e.preventDefault();
    e.stopPropagation();
  }

  return (
    <nav
      className={`tabbar${finger ? ' held' : ''}`}
      aria-label="Main"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={onPointerLeave}
      onClickCapture={skipClickAfterDrop}
      onContextMenu={(e) => press.current && e.preventDefault()}
    >
      {active >= 0 && (
        <span className="tab-marker" aria-hidden style={{ '--at': finger ? finger.at : active, '--glide': `${glide.ms}ms ${glide.easing}` } as CSSProperties} />
      )}
      {items.map((t, i) => (
        <Link key={t.to} to={t.to} className={`tab${i === lit ? ' lit' : ''}`} draggable={false} aria-current={i === active ? 'page' : undefined} aria-label={t.name}>
          <span className="icon-wrap"><Icon name={t.icon} size={22} />{t.badge}</span>
          <span>{t.label}</span>
        </Link>
      ))}
    </nav>
  );
}
