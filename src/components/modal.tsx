import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icon';
import { playClose, playOpen, takeOrigin } from '../lib/sheet-origin';

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * Bottom sheet on phones, centered dialog on wider screens. Only its × closes it: a tap on the backdrop or anywhere
 * inside the sheet, and Escape, leave it open (the owner may still close it itself, e.g. after saving).
 * Focus moves into the sheet, Tab stays inside it, and focus goes back to whatever opened it.
 * The page behind doesn't scroll while it's open (a scroll, like iOS revealing a focused field, is put back); html's
 * scrollbar-gutter (styles.css) keeps the page from shifting sideways when its scrollbar goes away.
 * Opened by a tap on a calendar item, it comes out of that item and its × sends it back there (lib/sheet-origin.ts).
 */
export function Modal({ title, onClose, children, head, className }: { title?: string; onClose: () => void; children: ReactNode; head?: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // Read during the first render: by the time effects run, a field inside may already have focus.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  // Also before any autoFocus field inside can make iOS scroll the page to it.
  const [y] = useState(() => window.scrollY);
  // The calendar item it was opened from, if any: it opens out of it, before its first paint.
  const [origin] = useState(takeOrigin);
  const [closing, setClosing] = useState(false);
  useLayoutEffect(() => (origin ? playOpen(ref.current!, origin) : undefined), [origin]);
  const close = () => {
    if (closing) return;
    const back = origin && playClose(ref.current!, origin);
    if (!back) return onClose();
    // Taps go through to the page at once; the owner closes it when it has landed, unless it already has (or another
    // item's sheet took its place).
    setClosing(true);
    const dialog = ref.current!;
    void back.then(() => dialog.isConnected && onClose());
  };
  useEffect(() => {
    const dialog = ref.current!;
    // A field focused inside wins; otherwise focus the dialog itself so screen readers start inside it.
    if (!dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
    // A page scroll is put back, except while the add sheet slides away (.leaving): a new item may scroll into view (land.ts).
    const onScroll = () => {
      if (window.scrollY !== y && !dialog.parentElement!.classList.contains('leaving')) window.scrollTo({ top: y, behavior: 'instant' });
    };
    window.addEventListener('scroll', onScroll);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll);
      document.body.style.overflow = overflow;
      // Only on a real close (the dialog is already out of the page); StrictMode's rehearsal unmount keeps it in.
      // Not if a tap while it flew back to its item already put focus somewhere on the page.
      const now = document.activeElement;
      if (!dialog.isConnected && opener?.isConnected && (!now || now === document.body)) opener.focus();
    };
  }, [opener, y]);

  return createPortal(
    <div className={`modal-backdrop${closing ? ' closing' : ''}`}>
      <div className={`modal${className ? ` ${className}` : ''}`} ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} data-from={origin?.variant}>
        <div className="modal-grip" aria-hidden />
        <div className="modal-head">
          {head ?? (title && <h2>{title}</h2>)}
          <button type="button" className="icon-button close" aria-label="Close" onClick={close}><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
