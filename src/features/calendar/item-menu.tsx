import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import { Icon } from '../../components/icon';
import { useDismiss } from '../../lib/use-dismiss';
import type { CalendarItem } from './build-items';

const EDGE = 8;
const FINGER_SLIP = 12;

export type MenuSpot = { key: string; x: number; y: number; opener: HTMLElement | null };

export function menuSpot(e: MouseEvent): MenuSpot | null {
  if (e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType === 'touch') return null;
  const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-item-key]') : null;
  if (!el?.dataset.itemKey) return null;
  return { key: el.dataset.itemKey, x: e.clientX, y: e.clientY, opener: el.matches('button') ? el : el.querySelector('button') };
}

export function ItemMenu({ item, spot, onClose, onToggle, onEdit }: {
  item: CalendarItem;
  spot: MenuSpot;
  onClose: () => void;
  onToggle: () => void;
  onEdit: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback((refocus: boolean) => {
    if (refocus) spot.opener?.focus({ preventScroll: true });
    onClose();
  }, [spot, onClose]);
  useDismiss(true, ref, close);

  useLayoutEffect(() => {
    const menu = ref.current!;
    menu.style.left = `${Math.max(EDGE, Math.min(spot.x, document.body.clientWidth - menu.offsetWidth - EDGE))}px`;
    menu.style.top = `${Math.max(EDGE, Math.min(spot.y, innerHeight - menu.offsetHeight - EDGE))}px`;
    menu.querySelector('button')?.focus({ preventScroll: true });
  }, [spot]);

  useEffect(() => {
    let scrolled = 0;
    const onWheel = (e: WheelEvent) => {
      scrolled += Math.abs(e.deltaX) + Math.abs(e.deltaY);
      if (scrolled > FINGER_SLIP) onClose();
    };
    window.addEventListener('wheel', onWheel);
    window.addEventListener('resize', onClose);
    window.addEventListener('popstate', onClose);
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('popstate', onClose);
    };
  }, [onClose]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') return;
    e.stopPropagation();
    if (e.key === 'Tab') {
      e.preventDefault();
      close(true);
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const rows = [...e.currentTarget.querySelectorAll('button')];
    const at = rows.findIndex((row) => row === document.activeElement);
    rows[(at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length].focus();
  };

  return (
    <div ref={ref} className="menu-panel item-menu" role="menu" tabIndex={-1} aria-label={item.title} onKeyDown={onKeyDown} onContextMenu={(e) => e.preventDefault()}>
      <button type="button" role="menuitem" tabIndex={-1} className="menu-item" onClick={() => (close(true), onToggle())}>
        <Icon name="check" />{item.isCompleted ? 'Mark not done' : 'Mark done'}
      </button>
      <button type="button" role="menuitem" tabIndex={-1} className="menu-item" onClick={() => (close(true), onEdit())}>
        <Icon name="edit" />Edit
      </button>
    </div>
  );
}
