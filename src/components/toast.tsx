import { useEffect, useRef, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** How long every notification stays: its action button's fill (or the bar under a plain message) runs out over it. */
export const TOAST_MS = 6000;

// Notifications stack in one column at the bottom of the screen, newest on top (CSS), oldest nearest the edge.
const host = document.createElement('div');
host.className = 'toasts';
document.body.append(host);

// One toast per lane: a new one closes the one before, so an older Undo is never left under a newer one. The Inbox
// notice has its own lane, so it and an Undo stack instead of closing each other.
const current = new Map<string, () => void>();

// One live region that is always in the page: screen readers miss regions that arrive already filled.
const live = document.createElement('div');
live.className = 'sr-only';
live.setAttribute('aria-live', 'polite');
document.body.append(live);

// Clear, then fill: the same words twice in a row are announced twice.
let pending: ReturnType<typeof setTimeout> | undefined;
export function announce(text: string) {
  clearTimeout(pending);
  live.textContent = '';
  pending = setTimeout(() => (live.textContent = text), 100);
}

const SECOND_TAP_MS = 500;

function catchSecondTap({ left, top, width, height }: DOMRect) {
  const shield = document.createElement('div');
  shield.className = 'tap-shield';
  Object.assign(shield.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  document.body.append(shield);
  setTimeout(() => shield.remove(), SECOND_TAP_MS);
}

const UNDO_KEY = /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'Command Z' : 'Control Z';

type Props = {
  children: ReactNode;
  onClose: () => void;
  /** An Undo button; Ctrl/⌘+Z presses it from anywhere. */
  undo?: () => void;
  undoLabel?: string;
  undoKey?: () => void;
  /** Any other action, such as View; pressing it closes the toast. */
  action?: { label: string; onClick: () => void };
  /** The action button's fill; the yellow accent when unset. */
  color?: string;
  lane?: 'inbox' | 'handed-back';
  ms?: number;
};

/**
 * A notification at the bottom of the screen. Its action button (Undo, View) fills up and runs out over `ms`, then
 * the notification closes; a plain message runs out as a thin bar under it. There's no close button: only time takes
 * it away. While it has the pointer or focus, or a sheet covers it, it waits full, then runs out from the start again.
 * Ctrl/⌘+Z presses the newest Undo, so it never has to be reached in time.
 */
export function Toast({ children, onClose, undo, undoLabel = 'Undo', undoKey, action, color, lane, ms = TOAST_MS }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  const keyUndo = useRef(undoKey);
  const restart = useRef(() => {});
  const said = useRef('');
  const undone = useRef(false);
  useEffect(() => {
    close.current = onClose;
    keyUndo.current = undoKey;
  }, [onClose, undoKey]);

  useEffect(() => {
    const key = lane ?? 'main';
    const mine = () => close.current();
    current.get(key)?.();
    current.set(key, mine);
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || t.closest('input, textarea, [contenteditable]')) return;
      // Only the newest Undo answers.
      if ([...host.querySelectorAll('.toast[data-undo]')].pop() !== ref.current) return;
      e.preventDefault();
      if (!keyUndo.current) return ref.current?.querySelector<HTMLButtonElement>('.toast-action')?.click();
      undone.current = true;
      keyUndo.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (current.get(key) === mine) current.delete(key);
      // An Undo that closes the toast still says so.
      if (undone.current) announce('Undone.');
    };
  }, [lane]);

  // The countdown: the CSS fill and this timer start together, and while held the fill shows full (data-held).
  useEffect(() => {
    const el = ref.current!;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pointer = false;
    const held = () => pointer || el.contains(document.activeElement) || !!document.querySelector('.modal-backdrop');
    let wasHeld = held();
    const start = () => {
      clearTimeout(timer);
      // Off and on again replays the fill from full.
      el.setAttribute('data-held', '');
      void el.offsetWidth;
      if (held()) return;
      el.removeAttribute('data-held');
      timer = setTimeout(() => close.current(), ms);
    };
    const update = () => {
      const now = held();
      if (now === wasHeld) return;
      wasHeld = now;
      start();
    };
    const enter = () => ((pointer = true), update());
    const leave = () => ((pointer = false), update());
    const blur = () => setTimeout(update);
    restart.current = start;
    start();
    // A sheet hides the toasts (CSS): they wait under it.
    const sheets = new MutationObserver(update);
    sheets.observe(document.body, { childList: true });
    el.addEventListener('pointerenter', enter);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('focusin', update);
    el.addEventListener('focusout', blur);
    return () => {
      clearTimeout(timer);
      sheets.disconnect();
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('focusin', update);
      el.removeEventListener('focusout', blur);
    };
  }, [ms]);

  // Announce the message without its buttons, plus how to undo from anywhere. New words start the countdown over.
  useEffect(() => {
    const copy = ref.current!.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('button:not(.link), [aria-hidden]').forEach((b) => b.remove());
    copy.querySelectorAll('li, .toast-note').forEach((line) => line.prepend('. '));
    const text = `${copy.textContent?.trim() ?? ''}${undo ? `. Press ${UNDO_KEY} to undo.` : ''}`;
    if (said.current === text) return;
    if (said.current) restart.current();
    said.current = text;
    undone.current = false; // the caller said what happened itself
    announce(text);
  });

  const press = undo ?? action?.onClick;
  const guardWhatIsUnder = (e: MouseEvent<HTMLDivElement>) => {
    const toast = e.currentTarget;
    const box = toast.getBoundingClientRect();
    if ((e.target as HTMLElement).closest('.toast-action')) return catchSecondTap(box);
    setTimeout(() => !toast.isConnected && catchSecondTap(box));
  };
  return createPortal(
    <div className="toast" ref={ref} data-undo={undo ? '' : undefined} style={{ '--toast-ms': `${ms}ms` } as CSSProperties} onClick={guardWhatIsUnder}>
      {children}
      {press && (
        <button
          type="button"
          className={`toast-action${color ? ' item-color' : ''}`}
          style={color ? ({ '--c': color } as CSSProperties) : undefined}
          onClick={() => {
            if (undo) undone.current = true;
            press();
            if (!undo) close.current();
          }}
        >
          {undo ? undoLabel : action!.label}
        </button>
      )}
    </div>,
    host,
  );
}
