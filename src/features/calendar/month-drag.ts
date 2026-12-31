import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { addDays, daysBetween } from '../../../shared/time';
import { itemDates, type CalendarItem } from './build-items';
import { canMove, movedTo, type Place } from './move-day';

const START_PX = 4;

type Drag = { key: string; from: string; x: number; y: number; width: number; moved: boolean; to?: string };

const dayUnder = (e: PointerEvent) =>
  document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest<HTMLElement>('.month-cell')?.dataset.date).find(Boolean);

export function useMonthDrag({ byDate, tz, onMove }: { byDate: Map<string, CalendarItem[]>; tz: string; onMove?: (i: CalendarItem, to: Place) => void }) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const swallowClick = useRef(false);

  const heldItem = (d: Drag) => byDate.get(d.from)?.find((i) => i.key === d.key && canMove(i));
  const follow = (d: Drag, e: PointerEvent): Drag => {
    const moved = d.moved || Math.hypot(e.clientX - d.x, e.clientY - d.y) >= START_PX;
    const to = moved ? dayUnder(e) : undefined;
    return moved === d.moved && to === d.to ? d : { ...d, moved, to };
  };

  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      swallowClick.current = drag.moved;
      setDrag(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [drag]);

  const grab = (item: CalendarItem, from: string) => canMove(item) ? (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.ctrlKey) return;
    setDrag({ key: item.key, from, x: e.clientX, y: e.clientY, width: e.currentTarget.getBoundingClientRect().width, moved: false });
  } : undefined;

  const held = drag?.moved ? heldItem(drag) : undefined;
  const days = drag?.to ? daysBetween(drag.from, drag.to) : 0;
  const landsOn = (date: string) => {
    const was = addDays(date, -days);
    return !!held && days !== 0 && itemDates(held, was, was, tz).length > 0;
  };

  return {
    busy: !!drag,
    held,
    width: drag?.width,
    landsOn,
    grab,
    grid: {
      onPointerDownCapture: () => void (swallowClick.current = false),
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        if (!drag) return;
        if (!e.buttons) return setDrag(null);
        e.currentTarget.style.setProperty('--x', `${e.clientX}px`);
        e.currentTarget.style.setProperty('--y', `${e.clientY}px`);
        const next = follow(drag, e);
        if (next.moved && !drag.moved) e.currentTarget.setPointerCapture(e.pointerId);
        setDrag(next);
      },
      onPointerUp: (e: PointerEvent) => {
        setTimeout(() => (swallowClick.current = false));
        if (!drag) return;
        setDrag(null);
        const last = follow(drag, e);
        swallowClick.current = last.moved;
        const item = heldItem(last);
        if (item && last.to && last.to !== last.from) onMove?.(item, movedTo(item, addDays(item.date, daysBetween(last.from, last.to)), tz));
      },
      onPointerCancel: () => setDrag(null),
      onClickCapture: (e: { stopPropagation: () => void }) => swallowClick.current && e.stopPropagation(),
    },
  };
}
