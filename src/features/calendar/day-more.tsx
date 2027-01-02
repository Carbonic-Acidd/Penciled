import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../components/icon';
import { formatDate } from '../../lib/format';
import { useDismiss } from '../../lib/use-dismiss';
import type { CalendarItem } from './build-items';
import { ItemChip } from './item-chip';
import { NOTE_GROW, notePlace } from './note-place';

const EDGE = 8;
const NOTE_WIDTH = 272;
const LAYERS_ABOVE = '.item-menu, .modal-backdrop, .toasts';

type Props = {
  date: string;
  items: CalendarItem[];
  tz: string;
  onOpen: (i: CalendarItem) => void;
  onDay: (date: string) => void;
};

export function DayMore({ hidden, ...day }: Props & { hidden: number }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    requestAnimationFrame(() => {
      if (!document.activeElement?.closest(LAYERS_ABOVE)) button.current?.focus({ preventScroll: true });
    });
  }, []);
  return (
    <>
      <button type="button" ref={button} className="more" aria-haspopup="dialog" aria-expanded={open} aria-label={`${hidden} more on ${formatDate(day.date, { weekday: 'long', month: 'long', day: 'numeric' })}`} onClick={() => setOpen(!open)}>+{hidden} more</button>
      {open && createPortal(<DayNote {...day} anchor={button} onClose={close} />, document.body)}
    </>
  );
}

function DayNote({ date, items, tz, onOpen, onDay, anchor, onClose }: Props & { anchor: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const note = useRef<HTMLDivElement>(null);
  const covered = useRef(false);
  const [openedAt] = useState(() => ({ x: window.scrollX, y: window.scrollY }));
  const inside = useRef({
    contains: (node: Node | null) => !!note.current?.contains(node) || (node instanceof Element && !!node.closest(LAYERS_ABOVE)),
  });
  const dismiss = useCallback((escaped: boolean) => {
    if (!escaped || !covered.current) onClose();
  }, [onClose]);
  useDismiss(true, inside, dismiss);

  useEffect(() => {
    const onKey = () => void (covered.current = !!document.querySelector('.item-menu, .modal-backdrop'));
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  useLayoutEffect(() => {
    const el = note.current!;
    const cell = anchor.current!.closest('.month-cell')!.getBoundingClientRect();
    const grid = anchor.current!.closest('.month')!.getBoundingClientRect();
    const { x, y } = openedAt;
    const bounds = {
      left: Math.max(EDGE, grid.left) + x,
      right: Math.min(document.body.clientWidth - EDGE, grid.right) + x,
      top: Math.max(EDGE + y, grid.top + window.scrollY),
      bottom: Math.min(innerHeight - EDGE + y, grid.bottom + window.scrollY),
    };
    el.style.width = `${Math.max(NOTE_WIDTH, cell.width + 2 * NOTE_GROW)}px`;
    el.style.minHeight = `${cell.height + 2 * NOTE_GROW}px`;
    el.style.maxHeight = `${bounds.bottom - bounds.top}px`;
    const spot = notePlace({ left: cell.left + window.scrollX, top: cell.top + window.scrollY }, { width: el.offsetWidth, height: el.offsetHeight }, bounds);
    el.style.left = `${spot.left}px`;
    el.style.top = `${spot.top}px`;
    el.style.transformOrigin = `${spot.originX}px ${spot.originY}px`;
  });

  useLayoutEffect(() => note.current!.querySelector<HTMLElement>('.chip')?.focus({ preventScroll: true }), []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const stops = [...e.currentTarget.querySelectorAll('button')];
    if (document.activeElement !== stops.at(e.shiftKey ? 0 : -1)) return;
    e.preventDefault();
    onClose();
  };

  const name = formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <div ref={note} className="menu-panel day-note" role="dialog" aria-label={name} onKeyDown={onKeyDown} onClickCapture={(e) => e.detail > 1 && e.stopPropagation()}>
      <div className="day-note-head">
        <button type="button" className="day-note-day" onClick={() => onDay(date)}>{name}<Icon name="right" size={14} /></button>
        <button type="button" className="day-note-close" aria-label="Close" onClick={onClose}><Icon name="close" size={16} /></button>
      </div>
      <div className="day-note-list">
        {items.map((i) => <ItemChip key={i.key} item={i} date={date} tz={tz} onOpen={onOpen} timed />)}
      </div>
    </div>
  );
}
