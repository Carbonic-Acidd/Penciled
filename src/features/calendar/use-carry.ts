import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { formatDateTime } from '../../lib/format';
import type { CalendarItem } from './build-items';
import { carriedTo, carryStep, isArrow, isBack, landed, pickUp, type Held } from './carry';
import type { Place } from './move-day';

export const CARRY_KEYS = 'Shift+ArrowUp Shift+ArrowDown Shift+ArrowLeft Shift+ArrowRight';

type Carry = Held & { key: string; startsAt: number; page: string };

const isStep = (e: KeyboardEvent | ReactKeyboardEvent) => e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && isArrow(e.key);

export function useCarry({ root, view, days, byDate, tz, busy, onMove, onStuck, onSay }: {
  root: RefObject<HTMLDivElement | null>;
  view: 'hours' | 'month';
  days: string[];
  byDate: Map<string, CalendarItem[]>;
  tz: string;
  busy: boolean;
  onMove?: (item: CalendarItem, to: Place) => void;
  onStuck?: (why: string) => void;
  onSay?: (words: string) => void;
}) {
  const [carry, setCarry] = useState<Carry | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const dropped = useRef<{ id: string; date: string } | null>(null);
  const page = days.join();
  const find = (key?: string) => [...byDate.values()].flat().find((i) => i.key === key);
  const item = carry?.page === page ? find(carry.key) : undefined;
  const again = item && pickUp(item, days, view, tz);
  const isSame = again && 'by' in again && again.by === carry?.by && item?.startsAt.getTime() === carry.startsAt;
  const held = carry && item && isSame ? { ...carry, item } : null;

  const to = held && carriedTo(held.item, held, tz);
  const moved = held && to && landed(held.item, to, tz);

  const step = (of: CalendarItem, from: Omit<Carry, 'at'> & Held, key: string, say = (when: string) => when) => {
    const next = { ...from, at: carryStep(from.at, key, { ...from, days, tz }) };
    setCarry(next);
    onSay?.(say(formatDateTime(carriedTo(of, next, tz).start, tz)));
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const key = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-item-key]')?.dataset.itemKey : undefined;
    const target = !held && !busy && isStep(e) && find(key);
    if (!target) return;
    e.preventDefault();
    const picked = pickUp(target, days, view, tz);
    if ('stuck' in picked) return onStuck?.(picked.stuck);
    step(target, { ...picked, key: target.key, startsAt: target.startsAt.getTime(), page }, e.key, (when) => `Moving ${target.title}. ${when}. Let go of Shift to drop it, or press Escape to put it back.`);
  };

  useEffect(() => {
    if (!carry) return;
    const putBack = () => {
      setCarry(null);
      onSay?.('Put back.');
    };
    if (!held || !to) return putBack();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Shift') return;
      if (e.key !== 'Escape' && !isStep(e)) return putBack();
      e.preventDefault();
      e.stopPropagation();
      if (e.key !== 'Escape') return step(held.item, held, e.key);
      putBack();
      document.activeElement?.scrollIntoView({ block: 'nearest' });
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' || e.shiftKey) return;
      if (isBack(held)) return putBack();
      setCarry(null);
      dropped.current = { id: held.item.itemId, date: held.at.date };
      onMove?.(held.item, to);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerdown', putBack, true);
    window.addEventListener('blur', putBack);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerdown', putBack, true);
      window.removeEventListener('blur', putBack);
    };
  });

  useLayoutEffect(() => {
    ghost.current?.scrollIntoView({ block: 'nearest' });
    ghost.current?.querySelector('.hg-time')?.scrollIntoView({ block: 'nearest' });
  }, [carry?.at]);

  useLayoutEffect(() => {
    if (!dropped.current || document.activeElement !== document.body) return;
    const { id, date } = dropped.current;
    const shown = root.current?.querySelector<HTMLElement>(`[data-item-id="${id}"]`) ?? root.current?.querySelector<HTMLElement>(`[data-date="${date}"] .more`);
    if (shown) shown.focus();
    else dropped.current = null;
  });

  useEffect(() => {
    const forget = (e: Event) => {
      const kept = e.type === 'focusin' && e.target instanceof Element && e.target.closest(`.toast, .more, [data-item-id="${dropped.current?.id}"]`);
      if (!kept) dropped.current = null;
    };
    window.addEventListener('pointerdown', forget);
    window.addEventListener('focusin', forget);
    return () => {
      window.removeEventListener('pointerdown', forget);
      window.removeEventListener('focusin', forget);
    };
  }, []);

  return { onKeyDown, ghost, carried: held && moved ? { key: held.key, by: held.by, date: held.at.date, back: isBack(held), item: moved } : null };
}
