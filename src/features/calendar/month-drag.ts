import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { daysBetween } from '../../../shared/time';
import { shiftDays, type CalendarItem } from './build-items';
import { canDrag } from './hour-grid';

const START_PX = 4;

type Drag = { key: string; from: string; x: number; y: number; moved: boolean; to?: string };

const dayUnder = (e: PointerEvent) =>
  document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest<HTMLElement>('.month-cell')?.dataset.date).find(Boolean);

export function useMonthDrag({ byDate, tz, onMove }: { byDate: Map<string, CalendarItem[]>; tz: string; onMove?: (i: CalendarItem, start: Date) => void }) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const swallowClick = useRef(false);

  const heldItem = (d: Drag) => byDate.get(d.from)?.find((i) => i.key === d.key && canDrag(i));
  const landing = (d: Drag) => {
    const item = heldItem(d);
    return item && d.to && d.to !== d.from ? shiftDays(item, daysBetween(d.from, d.to), tz) : undefined;
  };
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

  const grab = (item: CalendarItem, from: string) => canDrag(item) ? (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.ctrlKey) return;
    setDrag({ key: item.key, from, x: e.clientX, y: e.clientY, moved: false });
  } : undefined;

  return {
    held: drag?.moved ? heldItem(drag) : undefined,
    ghost: drag ? landing(drag) : undefined,
    grab,
    grid: {
      onPointerDownCapture: () => void (swallowClick.current = false),
      onPointerMove: (e: PointerEvent) => {
        if (!drag) return;
        if (!e.buttons) return setDrag(null);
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
        const [item, moved] = [heldItem(last), landing(last)];
        if (item && moved) onMove?.(item, moved.startsAt);
      },
      onPointerCancel: () => setDrag(null),
      onClickCapture: (e: { stopPropagation: () => void }) => swallowClick.current && e.stopPropagation(),
    },
  };
}
