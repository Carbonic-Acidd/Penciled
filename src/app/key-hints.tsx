import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components/icon';
import { announce } from '../components/toast';
import { drawnKey, spokenKey } from './key-names';

const FIELD = 'input, textarea, select, [contenteditable]';
const COVERED = '[role=dialog], .menu-panel';

type Hint = { key: string; label: string; x: number; y: number; place: 'kbd' | 'above' | 'edge' };

function readHints(): Hint[] {
  const newest = new Map<string, HTMLElement>();
  for (const el of document.querySelectorAll<HTMLElement>('[aria-keyshortcuts]')) {
    if (el.getClientRects().length) newest.set(el.getAttribute('aria-keyshortcuts')!, el);
  }
  return [...newest].map(([key, el]) => {
    const printed = el.querySelector('kbd');
    const box = (printed ?? el).getBoundingClientRect();
    const words = [...el.childNodes].filter((node) => node !== printed).map((node) => node.textContent).join('');
    return {
      key,
      label: el.getAttribute('aria-label') ?? words.trim(),
      x: box.left + box.width / 2,
      y: printed ? box.top + box.height / 2 : box.top,
      place: printed ? 'kbd' : el.matches('.cal-leaf') ? 'above' : 'edge',
    };
  });
}

export function KeyHints() {
  const [on, setOn] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || (e.target instanceof Element && e.target.closest(FIELD)) || document.querySelector(COVERED)) return;
      e.preventDefault();
      if (on) announce('Keys hidden.');
      setOn(!on);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [on]);

  return (
    <>
      <button ref={button} type="button" className="side-link keys-button" aria-pressed={on} aria-keyshortcuts="?" onClick={() => setOn(!on)}>
        <Icon name="keyboard" />Keys<kbd aria-hidden>?</kbd>
      </button>
      {on && <KeyCaps button={button} onAway={() => setOn(false)} />}
    </>
  );
}

function KeyCaps({ button, onAway }: { button: RefObject<HTMLButtonElement | null>; onAway: () => void }) {
  const [hints, setHints] = useState<Hint[]>([]);
  const away = useRef(onAway);
  useEffect(() => void (away.current = onAway));

  useLayoutEffect(() => {
    let frame = 0;
    const follow = () => {
      if (document.querySelector(COVERED) || document.activeElement?.matches(FIELD)) return away.current();
      const now = readHints();
      setHints((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now));
      frame = requestAnimationFrame(follow);
    };
    follow();
    if (!frame) return;
    announce(`Keys: ${readHints().map((h) => `${spokenKey(h.key)}, ${h.label}`).join('. ')}. Escape hides them.`);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!(e.target instanceof Node && button.current?.contains(e.target))) away.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      announce('Keys hidden.');
      away.current();
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [button]);

  return createPortal(
    <div className="key-caps" aria-hidden>
      {hints.map((h, i) => (
        <span key={h.key} className={`key-spot ${h.place}`} style={{ left: h.x, top: h.y, '--i': i } as CSSProperties}>
          <span className="key-cap" data-key={h.key}>{drawnKey(h.key)}</span>
        </span>
      ))}
    </div>,
    document.body,
  );
}
