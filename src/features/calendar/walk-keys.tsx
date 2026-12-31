import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CalendarItem } from './build-items';
import { firstStop, nextStop, walkStops, type Shown, type Stop, type WalkKey } from './walk';
import { WalkMark } from './walk-mark';

const KEYS: Record<string, WalkKey> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
const STOP = ':is(.month, .hg) :is([data-item-key], .more)';
const OVERLAY = '[aria-modal=true], .menu-panel';
const FIELD = 'input, textarea, select, [contenteditable]';
const DRAGGING = '.hg-ghost, .resizing, .dragging';
const CLEAR = 12;

function elementOf({ kind, key, day }: Stop): HTMLElement | null {
  if (kind === 'more') return document.querySelector(`.month [data-date="${day}"] .more`);
  const item = `[data-item-key="${CSS.escape(key)}"]`;
  return document.querySelector<HTMLElement>(`:is(.month, .hg) [data-date="${day}"] ${item}`) ?? document.querySelector<HTMLElement>(`:is(.month, .hg) ${item}`);
}

function reveal(el: HTMLElement) {
  const grid = el.closest('.hg');
  const head = grid?.querySelector<HTMLElement>('.hg-head');
  if (!grid || !head) return el.scrollIntoView({ block: 'nearest' });
  grid.scrollIntoView({ block: 'nearest' });
  if (head.contains(el)) return;
  const box = el.getBoundingClientRect();
  const top = head.getBoundingClientRect().bottom + CLEAR;
  const bottom = grid.getBoundingClientRect().bottom - CLEAR;
  if (box.top < top || box.height > bottom - top) grid.scrollTop += box.top - top;
  else if (box.bottom > bottom) grid.scrollTop += box.bottom - bottom;
}

export function Walk({ month, today, loaded, onTurn, onToggle, ...shown }: Shown & {
  month: string;
  today: string;
  loaded: boolean;
  onTurn: (by: 1 | -1) => void;
  onToggle: (item: CalendarItem) => void;
}) {
  const { view, days, byDate, tz } = shown;
  const period = `${view} ${days[0]}`;
  const [marked, setMarked] = useState<{ id: string; el: HTMLElement; held: boolean } | null>(null);
  const picked = useRef<Stop | null>(null);
  const looking = useRef<{ from: Stop | null; key: WalkKey; leaving?: string; period?: string; empty?: boolean } | null>(null);
  const lastInput = useRef('');

  const ownDays = view === 'month' ? days.filter((d) => d.startsWith(month)) : days;
  const stopAt = (el: Element | null): Stop | null => {
    if (!el?.matches(STOP)) return null;
    const key = el instanceof HTMLElement ? el.dataset.itemKey ?? 'more' : '';
    const day = el.closest<HTMLElement>('[data-date]')?.dataset.date ?? (picked.current?.key === key ? picked.current.day : undefined);
    const same = walkStops(shown).filter((s) => s.key === key);
    return same.find((s) => s.day === day) ?? same[0] ?? null;
  };
  const pick = (stop: Stop | undefined, held: boolean) => {
    const el = stop && elementOf(stop);
    if (!el) return;
    el.focus({ preventScroll: true });
    looking.current = null;
    picked.current = stop;
    reveal(el);
    setMarked({ id: `${stop.day} ${stop.key}`, el, held });
  };
  const letGo = () => {
    picked.current = null;
    looking.current = null;
    setMarked(null);
  };
  const start = () => {
    const stops = walkStops(shown);
    const own = stops.filter((s) => ownDays.includes(s.day));
    return firstStop({ stops: own.length ? own : stops, days: own.length ? ownDays : days, byDate, today, now: new Date(), tz });
  };

  useLayoutEffect(() => {
    const look = looking.current;
    if (look) {
      if (look.leaving === period) return;
      look.period ??= period;
      const busy = document.querySelector(OVERLAY) || document.activeElement?.matches(FIELD);
      if (busy || look.period !== period) looking.current = null;
      if (!looking.current || look.empty || !loaded) return;
      const found = look.from ? nextStop({ stops: walkStops(shown), from: look.from, key: look.key, view }) : start();
      if (found) return pick(found, false);
      look.empty = true;
      if (document.activeElement?.matches(STOP)) looking.current = null;
      return;
    }
    if (!picked.current || document.activeElement !== document.body || document.querySelector(OVERLAY)) return;
    const { key, day } = picked.current;
    if (elementOf(picked.current)) pick(picked.current, true);
    else if (view === 'month' && byDate.get(day)?.some((i) => i.key === key)) pick(walkStops(shown).find((s) => s.kind === 'more' && s.day === day), true);
    else letGo();
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      lastInput.current = e.key;
      const target = e.target instanceof Element ? e.target : null;
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || target?.closest(FIELD) || document.querySelector(OVERLAY)) return;
      if (document.querySelector(DRAGGING)) return;
      const at = stopAt(document.activeElement);
      const walking = picked.current && at;
      const look = looking.current;
      if (e.key === 'Escape') {
        if (walking && document.activeElement instanceof HTMLElement) document.activeElement.blur();
        return letGo();
      }
      if (e.key.toLowerCase() === 'x') {
        const item = walking && byDate.get(at.day)?.find((i) => i.key === at.key);
        if (!item) return;
        e.preventDefault();
        if (!e.repeat) onToggle(item);
        return;
      }
      const key = KEYS[e.key];
      if (!key) return;
      const sideways = key === 'left' || key === 'right';
      if (sideways && (view === 'day' || !(walking || look?.from))) return;
      const first = !at && loaded && !sideways ? start() : undefined;
      if (at || sideways || first || !loaded) e.preventDefault();
      if (look && !loaded && e.repeat) return;
      const by = key === 'left' || key === 'up' ? -1 : 1;
      const turn = (from: Stop) => {
        looking.current = { from, key, leaving: period };
        onTurn(by);
      };
      if (look?.from && sideways) return turn({ ...look.from, day: by === 1 ? ownDays[ownDays.length - 1] : ownDays[0] });
      if (!at) {
        if (loaded) pick(first, e.repeat);
        else looking.current ??= { from: null, key, period };
        return;
      }
      const next = nextStop({ stops: walkStops(shown), from: at, key, view });
      if (next) pick(next, e.repeat);
      else turn(at);
    };
    const onPointerDown = (e: PointerEvent) => {
      lastInput.current = 'pointer';
      if (!(e.target instanceof Element) || !e.target.closest(`${OVERLAY}, .toast`)) letGo();
    };
    const onFocus = (e: FocusEvent) => {
      if (!(e.target instanceof HTMLElement)) return;
      const tabbed = lastInput.current === 'Tab';
      if (tabbed || !e.target.matches('h1, #main')) looking.current = null;
      if (e.target.closest(`${OVERLAY}, .toast`)) return;
      if (tabbed && e.target.matches(STOP)) return pick(stopAt(e.target) ?? undefined, false);
      if (picked.current && elementOf(picked.current) === e.target) return;
      picked.current = null;
      setMarked(null);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('focusin', onFocus);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('focusin', onFocus);
    };
  });

  return marked && <WalkMark key={marked.id} el={marked.el} held={marked.held} />;
}
