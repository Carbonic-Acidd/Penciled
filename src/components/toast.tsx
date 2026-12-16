import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icon';

// One toast at a time: a new one closes the one before, so an older Undo is never hidden underneath it.
let closeCurrent: (() => void) | null = null;

// One live region that is always in the page: screen readers miss regions that arrive already filled.
const live = document.createElement('div');
live.className = 'sr-only';
live.setAttribute('aria-live', 'polite');
document.body.append(live);

const UNDO_KEY = /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'Command Z' : 'Control Z';

/**
 * A message at the bottom of the screen. It waits while it has focus or the pointer, and Ctrl/⌘+Z presses its
 * action (Undo), so it never has to be reached in time.
 */
export function Toast({ children, onClose, ms = 10_000 }: { children: ReactNode; onClose: () => void; ms?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const mine = () => close.current();
    closeCurrent?.();
    closeCurrent = mine;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || t.closest('input, textarea, [contenteditable]')) return;
      const action = ref.current?.querySelector<HTMLButtonElement>('.toast-action');
      if (!action) return;
      e.preventDefault();
      action.click();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (closeCurrent === mine) closeCurrent = null;
    };
  }, []);

  useEffect(() => {
    const el = ref.current!;
    let timer = setTimeout(onClose, ms);
    const hold = () => clearTimeout(timer);
    const resume = () => {
      if (el.matches(':hover, :focus-within')) return;
      clearTimeout(timer);
      timer = setTimeout(onClose, ms);
    };
    const blur = () => setTimeout(resume);
    el.addEventListener('pointerenter', hold);
    el.addEventListener('focusin', hold);
    el.addEventListener('pointerleave', resume);
    el.addEventListener('focusout', blur);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('pointerenter', hold);
      el.removeEventListener('focusin', hold);
      el.removeEventListener('pointerleave', resume);
      el.removeEventListener('focusout', blur);
    };
  }, [onClose, ms]);

  // Announce the message without its buttons, plus how to undo from anywhere.
  useEffect(() => {
    const copy = ref.current!.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('button:not(.link)').forEach((b) => b.remove());
    const hasAction = !!ref.current!.querySelector('.toast-action');
    const text = `${copy.textContent?.trim() ?? ''}${hasAction ? `. Press ${UNDO_KEY} to undo.` : ''}`;
    if (live.textContent !== text) live.textContent = text;
  });

  return createPortal(
    <div className="toast" ref={ref}>
      {children}
      <button type="button" className="close" aria-label="Dismiss" onClick={onClose}><Icon name="close" size={18} /></button>
    </div>,
    document.body,
  );
}
