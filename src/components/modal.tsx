import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { spring } from '../lib/spring';
import { nudgeStatusBar } from '../lib/status-bar';
import { Icon } from './icon';

const PHONE = '(max-width: 759px)';
const UNDIM_MS = 340;
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const stillMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

function settleBack(dialog: HTMLElement, from: number) {
  if (!from || stillMotion()) return;
  const { easing, ms } = spring(0.4);
  dialog.animate([{ transform: `translateY(${from}px)` }, { transform: 'none' }], { duration: ms, easing });
}

/**
 * Focus moves into the sheet, Tab stays inside it, and focus goes back to whatever opened it.
 * The page behind doesn't scroll while it's open (a scroll, like iOS revealing a focused field, is put back); html's
 * scrollbar-gutter (styles.css) keeps the page from shifting sideways when its scrollbar goes away.
 */
export function Modal({ title, onClose, children, head, className, swipeToClose = true }: {
  title?: string;
  onClose: () => void | Promise<void>;
  children: ReactNode;
  head?: ReactNode;
  className?: string;
  swipeToClose?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ from: number; y: number; t: number; v: number } | null>(null);
  // Read during the first render: by the time effects run, a field inside may already have focus.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  // Also before any autoFocus field inside can make iOS scroll the page to it.
  const [y] = useState(() => window.scrollY);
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
      if (!dialog.isConnected && opener?.isConnected) opener.focus();
    };
  }, [opener, y]);

  const grab = (e: PointerEvent<HTMLDivElement>) => {
    const dialog = e.currentTarget;
    if (!swipeToClose || e.button !== 0 || !matchMedia(PHONE).matches || dialog.parentElement!.classList.contains('leaving')) return;
    if (e.clientY > headRef.current!.getBoundingClientRect().bottom || (e.target as Element).closest('button, a, input, textarea, select')) return;
    const onScreenY = new DOMMatrix(getComputedStyle(dialog).transform).m42;
    dialog.getAnimations().forEach((a) => a.cancel());
    dialog.style.transform = `translateY(${onScreenY}px)`;
    dialog.setPointerCapture(e.pointerId);
    drag.current = { from: e.clientY - onScreenY, y: e.clientY, t: e.timeStamp, v: 0 };
  };

  const pull = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (e.timeStamp > d.t) d.v = (e.clientY - d.y) / (e.timeStamp - d.t);
    d.y = e.clientY;
    d.t = e.timeStamp;
    e.currentTarget.style.transform = `translateY(${Math.max(0, e.clientY - d.from)}px)`;
  };

  const letGo = async (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const dialog = e.currentTarget;
    const backdrop = dialog.parentElement!;
    const dy = Math.max(0, e.clientY - d.from);
    const heldStill = e.timeStamp - d.t > 100;
    const v = heldStill ? 0 : d.v;
    dialog.style.transform = '';
    if (e.type !== 'pointerup' || (dy <= dialog.offsetHeight / 3 && (v <= 0.5 || dy <= 10))) return settleBack(dialog, dy);
    const gone = dialog.offsetHeight + 24;
    backdrop.classList.add('leaving');
    nudgeStatusBar();
    if (!stillMotion()) {
      dialog.animate([{ transform: `translateY(${dy}px)` }, { transform: `translateY(${gone}px)` }], { duration: UNDIM_MS, easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)', fill: 'forwards' });
      await new Promise((r) => setTimeout(r, UNDIM_MS));
    }
    await onClose();
    await twoFrames();
    if (!dialog.isConnected) return;
    backdrop.classList.remove('leaving');
    nudgeStatusBar();
    dialog.getAnimations().forEach((a) => a.cancel());
    settleBack(dialog, gone);
  };

  return createPortal(
    <div className="modal-backdrop">
      <div
        className={`modal${swipeToClose ? ' swipe' : ''}${className ? ` ${className}` : ''}`}
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onPointerDown={grab}
        onPointerMove={pull}
        onPointerUp={letGo}
        onPointerCancel={letGo}
        onKeyDown={(e) => e.key === 'Escape' && !e.repeat && !e.nativeEvent.isComposing && swipeToClose && void onClose()}
      >
        <div className="modal-grip" aria-hidden />
        <div className="modal-head" ref={headRef}>
          {head ?? (title && <h2>{title}</h2>)}
          <button type="button" className="icon-button close" aria-label="Close" onClick={() => void onClose()}><Icon name="close" /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
