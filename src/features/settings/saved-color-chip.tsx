import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { announce } from '../../components/toast';
import type { SavedColor } from '../../lib/use-saved-colors';

const HOLD_MS = 600;
const HINT_MS = 1800;
const DRIFT_PX = 28;
const LOOP = 'M16.4 3.4C9.2 3 3.5 8.5 3.4 15.7 3.3 23 8.9 28.7 16 28.7c7.2 0 12.7-5.5 12.6-12.7C28.5 8.9 23.4 3.7 15.6 3.3';

type Props = { color: SavedColor; drawn: boolean; onRemove: (chip: HTMLElement) => Promise<void> };

function ignoreKeyUntilUp() {
  const up = new AbortController();
  const options = { capture: true, signal: up.signal };
  window.addEventListener('keydown', (e) => e.repeat && e.preventDefault(), options);
  window.addEventListener('keyup', (e) => {
    e.preventDefault();
    up.abort();
  }, options);
}

export function SavedColorChip({ color, drawn, onRemove }: Props) {
  const [press, setPress] = useState<'idle' | 'holding' | 'tapped' | 'leaving'>('idle');
  const chip = useRef<HTMLLIElement>(null);
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
  const from = useRef({ x: 0, y: 0 });
  const hint = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => {
    clearTimeout(hold.current);
    clearTimeout(hint.current);
  }, []);

  async function leave() {
    hold.current = undefined;
    setPress('leaving');
    await onRemove(chip.current!);
    setPress('idle');
  }

  function start(byKey: boolean) {
    if (press === 'leaving' || hold.current) return;
    clearTimeout(hint.current);
    setPress('holding');
    hold.current = setTimeout(() => {
      if (byKey) ignoreKeyUntilUp();
      void leave();
    }, HOLD_MS);
  }

  function cancel() {
    if (!hold.current) return false;
    clearTimeout(hold.current);
    hold.current = undefined;
    setPress('idle');
    return true;
  }

  function letGo() {
    if (!cancel()) return;
    setPress('tapped');
    announce(`Press and hold to remove ${color.name}.`);
    hint.current = setTimeout(() => setPress('idle'), HINT_MS);
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (e.type === 'keyup') letGo();
    else if (!e.repeat) start(true);
  };
  const clickedByAssistiveTech = (detail: number) => detail === 0 && press !== 'leaving';

  return (
    <li ref={chip} data-color={color.id} data-press={press} className={`saved-color${drawn ? ' drawn' : ''}`} style={{ '--hold': `${HOLD_MS}ms` } as CSSProperties}>
      <span className="color-dot" style={{ '--c': color.hex } as CSSProperties} />
      <span className="saved-color-name">{color.name}</span>
      <button
        type="button"
        className="saved-color-remove"
        aria-label={`Remove ${color.name}`}
        aria-description="Press and hold"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = { x: e.clientX, y: e.clientY };
          start(false);
        }}
        onPointerMove={(e) => Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > DRIFT_PX && cancel()}
        onPointerUp={letGo}
        onPointerCancel={cancel}
        onBlur={cancel}
        onKeyDown={onKey}
        onKeyUp={onKey}
        onClick={(e) => clickedByAssistiveTech(e.detail) && void leave()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <path className="disc" d={LOOP} />
          <path className="loop" d={LOOP} pathLength={100} />
          <path className="x" d="M11.8 11.6c2.6 3.2 5.3 6 8.7 8.9M20.4 11.4c-3.3 2.8-6 5.7-8.6 9.3" />
        </svg>
      </button>
      <span className="hold-hint" aria-hidden="true">Hold to remove</span>
    </li>
  );
}
