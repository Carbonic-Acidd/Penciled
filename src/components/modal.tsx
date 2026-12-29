import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { spring } from '../lib/spring';
import { nudgeStatusBar } from '../lib/status-bar';
import { reducedMotion } from '../lib/use-media-query';
import { Icon } from './icon';

const PHONE = '(max-width: 759px)';
const UNDIM_MS = 340;
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const twoFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

const down = (y: number) => `translate3d(0, ${y}px, 0)`;

const dockedKeys = () => document.querySelector<HTMLElement>('.phone-keys');

function settleBack(sliding: HTMLElement[], from: number) {
  if (!from || reducedMotion()) return;
  const { easing, ms } = spring(0.4);
  for (const el of sliding) {
    el.animate([{ transform: down(from) }, { transform: 'none' }], { duration: ms, easing });
    el.dispatchEvent(new AnimationEvent('animationstart', { bubbles: true }));
  }
}

function holdAboveKeyboard(dialog: HTMLElement, backdrop: HTMLElement) {
  const field = dialog.querySelector<HTMLTextAreaElement>('textarea:focus');
  const fieldHeight = field?.offsetHeight;
  const { height, paddingBottom } = getComputedStyle(dialog);
  const keyboard = window.innerHeight - backdrop.offsetTop - backdrop.offsetHeight + parseFloat(getComputedStyle(backdrop).paddingBottom);
  Object.assign(dialog.style, { height, paddingBottom });
  Object.assign(backdrop.style, { top: '0', bottom: '0', height: 'auto', paddingBottom: `${keyboard}px` });
  if (field) field.style.minHeight = `${fieldHeight}px`;
  return () => {
    Object.assign(dialog.style, { height: '', paddingBottom: '' });
    Object.assign(backdrop.style, { top: '', bottom: '', height: '', paddingBottom: '' });
    if (field) field.style.minHeight = '';
  };
}

function blurInside(dialog: HTMLElement) {
  const el = document.activeElement;
  if (el instanceof HTMLElement && dialog.contains(el)) el.blur();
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
  const drag = useRef<{ sliding: HTMLElement[]; from: number; y: number; t: number; v: number } | null>(null);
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
      const beside = dialog.querySelector('.scratch') ? [...document.querySelectorAll<HTMLElement>('.toast[data-over-pad] button')] : [];
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE), ...beside];
      if (!items.length) return;
      const at = items.findIndex((el) => el === document.activeElement);
      const wraps = e.shiftKey ? at <= 0 : at === items.length - 1;
      const next = e.shiftKey ? items.at(Math.max(at, 0) - 1)! : items[(at + 1) % items.length];
      if (!wraps && !beside.includes(items[at]) && !beside.includes(next)) return;
      if (e.shiftKey || document.activeElement !== dialog) {
        e.preventDefault();
        next.focus();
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
    const keys = dockedKeys();
    const sliding = keys ? [dialog, keys] : [dialog];
    for (const el of sliding) {
      el.getAnimations().forEach((a) => a.cancel());
      el.style.transform = down(onScreenY);
    }
    dialog.setPointerCapture(e.pointerId);
    drag.current = { sliding, from: e.clientY - onScreenY, y: e.clientY, t: e.timeStamp, v: 0 };
  };

  const pull = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (e.timeStamp > d.t) d.v = (e.clientY - d.y) / (e.timeStamp - d.t);
    d.y = e.clientY;
    d.t = e.timeStamp;
    const y = Math.max(0, e.clientY - d.from);
    d.sliding.forEach((el) => (el.style.transform = down(y)));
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
    d.sliding.forEach((el) => (el.style.transform = ''));
    if (e.type !== 'pointerup' || (dy <= dialog.offsetHeight / 3 && (v <= 0.5 || dy <= 10))) return settleBack(d.sliding, dy);
    const gone = window.innerHeight - dialog.getBoundingClientRect().top + 24;
    const letLayoutGo = document.documentElement.hasAttribute('data-keyboard') ? holdAboveKeyboard(dialog, backdrop) : undefined;
    if (letLayoutGo) blurInside(dialog);
    backdrop.classList.add('leaving');
    nudgeStatusBar();
    if (!reducedMotion()) {
      d.sliding.forEach((el) => el.animate([{ transform: down(dy) }, { transform: down(gone) }], { duration: UNDIM_MS, easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)', fill: 'forwards' }));
      await new Promise((r) => setTimeout(r, UNDIM_MS));
    }
    if (dockedKeys()) blurInside(dialog);
    await onClose();
    await twoFrames();
    if (!dialog.isConnected) return;
    backdrop.classList.remove('leaving');
    nudgeStatusBar();
    dialog.getAnimations().forEach((a) => a.cancel());
    letLayoutGo?.();
    if (document.activeElement === document.body) dialog.focus({ preventScroll: true });
    settleBack([dialog], gone);
  };

  return createPortal(
    <div className="modal-backdrop">
      <div
        className={`modal${swipeToClose ? ' swipe' : ''}${className ? ` ${className}` : ''}`}
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-owns="toasts"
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
