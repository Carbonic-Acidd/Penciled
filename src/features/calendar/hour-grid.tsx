import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { utcToZoned, zonedToUtc } from '../../../shared/time';
import { formatDate, formatDateTime, formatTime, formatWallTime, hhmm } from '../../lib/format';
import { isRecent } from '../../lib/recent';
import { useNow } from '../../lib/use-now';
import { isAllDay, itemDates, type CalendarItem } from './build-items';
import { canResize, draggedEnd } from './event-length';
import { canMove } from './move-day';
import { shortTitle } from './item-chip';
import { nowAt } from './now';

const HOUR = 64; // px per hour
const DAY = 24 * 60;
const MIN_BLOCK = 45; // minutes of height the shortest block (and every due item) takes: room for its name and time
const SNAP = 15;
const HEAD = 40;
const LINE = 16.25;
const LARGEST_REM = 16 / 0.8125;
const STEP = 10;

export const dropMinute = (top: number, dy: number) => Math.min(Math.max(top + Math.round((dy / HOUR) * 60 / SNAP) * SNAP, 0), DAY - 1);

const PENCIL_AFTER = 8;
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);

export function pencilRange(fromY: number, toY: number): { start: number; end: number } | null {
  if (Math.abs(toY - fromY) < PENCIL_AFTER) return null;
  const snap = (y: number) => clamp(Math.round((y / HOUR) * 60 / SNAP) * SNAP, 0, DAY);
  const from = snap(fromY);
  const to = snap(toY) === from ? from + SNAP * Math.sign(toY - fromY) : snap(toY);
  return { start: clamp(Math.min(from, to), 0, DAY - SNAP), end: clamp(Math.max(from, to), SNAP, DAY) };
}

export function rangeLabel(start: number, end: number): string {
  const [from, to] = [start, end % DAY].map((min) => formatWallTime(hhmm(min)));
  return `${end < DAY && from.slice(-2) === to.slice(-2) ? from.slice(0, -2) : from}–${to}`;
}

type Span = { top: number; bottom: number };
export type Slip = { lane: number; span: number; lanes: number; depth: number; clear: number };

export function stack<T extends Span>(sorted: T[]): (T & Slip)[] {
  const slips = sorted.map((s) => ({ ...s, lane: 0, span: 1, lanes: 1, depth: 0, clear: s.bottom - s.top }));
  const meet = (a: Span, b: Span) => a.top < b.bottom && b.top < a.bottom;
  const level = (a: Span, b: Span) => meet(a, b) && Math.abs(a.top - b.top) < HEAD;
  const clusters: (typeof slips)[] = [];
  let end = -1;
  for (const s of slips) {
    if (s.top >= end) clusters.push([]);
    clusters[clusters.length - 1].push(s);
    end = Math.max(end, s.bottom);
  }
  for (const cluster of clusters) {
    let lanes = 0;
    cluster.forEach((p, i) => {
      const under = cluster.slice(0, i).filter((q) => meet(p, q));
      const empty = Array.from({ length: lanes }, (_, l) => l).find((l) => under.every((q) => q.lane !== l));
      if (empty !== undefined) p.lane = empty;
      else while (under.some((q) => q.lane === p.lane && level(p, q))) p.lane++;
      lanes = Math.max(lanes, p.lane + 1);
    });
    cluster.forEach((p, i) => {
      p.lanes = lanes;
      const taken = (lane: number) => cluster.some((q, k) => q !== p && q.lane === lane && (k < i ? meet(p, q) : level(p, q)));
      while (p.lane + p.span < lanes && !taken(p.lane + p.span)) p.span++;
    });
    cluster.forEach((p, i) => {
      for (const q of cluster.slice(0, i)) {
        if (!meet(p, q) || q.lane >= p.lane + p.span || p.lane >= q.lane + q.span) continue;
        q.clear = Math.min(q.clear, p.top - q.top);
        if (q.lane <= p.lane) p.depth = Math.max(p.depth, Math.min(q.depth + 1, 4));
      }
    });
  }
  return slips;
}

export function titleLines(px: number, rem = 16): number {
  const lines = Math.floor((px - 5) / (LINE * (rem / 16) + 1));
  return lines >= 5 ? 3 : lines >= 3 ? 2 : 1;
}

export function timeParts(from: string, to: string | null, sameDay: boolean): { start: string; end: string } {
  const shared = !!to && sameDay && from.slice(-2) === to.slice(-2);
  return { start: shared ? from.slice(0, -2) : from, end: to ? `–${to}` : '' };
}

let kept: { days: string; scrollTop: number } | null = null;
const keepScroll = (at: typeof kept) => void (kept = at);

const minutesOf = (d: Date, tz: string) => {
  const [h, m] = utcToZoned(d, tz).time.split(':').map(Number);
  return h * 60 + m;
};
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

type Placed = { item: CalendarItem; top: number; bottom: number; before: boolean; after: boolean } & Slip;

/** The part of an item on `date`, in minutes from midnight: after-midnight parts start at 0, parts that go on end at 24:00. */
function part(item: CalendarItem, date: string, tz: string) {
  const before = item.date < date;
  const start = before ? 0 : minutesOf(item.startsAt, tz);
  const after = !!item.endsAt && utcToZoned(item.endsAt, tz).date !== date;
  const end = item.isMarker ? start : after ? DAY : minutesOf(item.endsAt!, tz);
  return { start, end, before, after };
}

function layout(items: CalendarItem[], date: string, tz: string): Placed[] {
  const placed = items
    .map((item) => {
      const { start, end, before, after } = part(item, date, tz);
      const height = Math.max(end - start, MIN_BLOCK);
      const top = Math.min(start, DAY - height);
      return { item, top, bottom: top + height, before, after };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  return stack(placed);
}

/** All day row: each span is one bar across the columns it covers, stacked in rows when they overlap. */
function spanBars(items: CalendarItem[], days: string[], tz: string) {
  const rowEnds: number[] = [];
  return items.map((item) => {
    const covered = itemDates(item, days[0], days[days.length - 1], tz);
    const first = days.indexOf(covered[0]);
    const last = days.indexOf(covered[covered.length - 1]);
    let row = rowEnds.findIndex((end) => end < first);
    if (row < 0) row = rowEnds.push(last) - 1;
    else rowEnds[row] = last;
    return { item, first, last, row };
  });
}

type Drag = { item: CalendarItem; x: number; y: number; top: number; col: number; moved: boolean; toCol: number; toMin: number };
type Stretch = { item: CalendarItem; date: string; fromY: number; endsAt: Date; moved: boolean };
type Pencil = { date: string; fromY: number; toY: number };

/**
 * Laptop week/day hour grid over the whole day, opened at the morning (or now). Every item is a block: name, then time.
 * One-off events and coursework can be dragged (mouse) to a new time or day, snapping to 15 minutes.
 */
export function HourGrid(props: {
  days: string[];
  today: string;
  byDate: Map<string, CalendarItem[]>;
  tz: string;
  onOpen: (i: CalendarItem) => void;
  onMove: (i: CalendarItem, start: Date) => void;
  onResize: (i: CalendarItem, endsAt: Date) => void;
  onPencil: (date: string, start: string, end: string) => void;
  onDay?: (date: string) => void;
}) {
  const { days, today, byDate, tz, onOpen, onMove, onResize, onPencil, onDay } = props;
  const now = useNow();
  const rem = Math.min(parseFloat(getComputedStyle(document.documentElement).fontSize), LARGEST_REM);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [stretch, setStretch] = useState<Stretch | null>(null);
  const [pencil, setPencil] = useState<Pencil | null>(null);
  const suppressClick = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const cols = useRef<HTMLDivElement>(null);

  const timed = days.map((d) => (byDate.get(d) ?? []).filter((i) => !isAllDay(i.startsAt, i.endsAt, tz)));
  const spans = [...new Map(days.flatMap((d) => byDate.get(d) ?? []).filter((i) => isAllDay(i.startsAt, i.endsAt, tz)).map((i) => [i.key, i])).values()];
  const bars = spanBars(spans, days, tz);
  const y = (min: number) => (min / 60) * HOUR;
  const nowMin = minutesOf(now, tz);
  const running = nowAt(byDate.get(today) ?? [], now, tz)?.running ?? [];

  // Open at now on today's period; otherwise at 8am, or earlier if something starts earlier. An hour of context above.
  const firstStart = Math.min(8 * 60, ...timed.flatMap((list, c) => list.filter((i) => i.date === days[c]).map((i) => minutesOf(i.startsAt, tz))));
  useLayoutEffect(() => {
    const target = days.includes(today) ? nowMin : firstStart;
    if (scroller.current) scroller.current.scrollTop = kept?.days === days.join() ? kept.scrollTop : Math.max(0, y(target) - HOUR);
    const forget = setTimeout(() => keepScroll(null));
    return () => clearTimeout(forget);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the period changes
  }, [days[0], days.length]);

  useEffect(() => {
    if (!drag && !pencil && !stretch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (drag || stretch) suppressClick.current = true;
      setDrag(null);
      setStretch(null);
      setPencil(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [drag, pencil, stretch]);

  function down(e: PointerEvent, p: Placed, col: number) {
    suppressClick.current = false;
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.ctrlKey || !canMove(p.item) || p.before) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const top = minutesOf(p.item.startsAt, tz); // a block pinned to the bottom still moves from its real time
    setDrag({ item: p.item, x: e.clientX, y: e.clientY, top, col, moved: false, toCol: col, toMin: top });
  }
  const gridY = (e: PointerEvent) => e.clientY - cols.current!.getBoundingClientRect().top;
  function grabEnd(e: PointerEvent, item: CalendarItem, date: string) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.ctrlKey) return;
    e.stopPropagation();
    suppressClick.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
    setStretch({ item, date, fromY: gridY(e), endsAt: item.endsAt!, moved: false });
  }
  function startPencil(e: PointerEvent, date: string) {
    if (e.target !== e.currentTarget || e.pointerType !== 'mouse' || e.button !== 0 || e.ctrlKey) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setPencil({ date, fromY: gridY(e), toY: gridY(e) });
  }
  function move(e: PointerEvent) {
    if (pencil) setPencil(e.buttons ? { ...pencil, toY: gridY(e) } : null);
    if (stretch) {
      const dy = gridY(e) - stretch.fromY;
      if (!e.buttons) setStretch(null);
      else if (stretch.moved || Math.abs(dy) >= 4) {
        const { item, date } = stretch;
        setStretch({ ...stretch, moved: true, endsAt: draggedEnd(item, { date, ...part(item, date, tz) }, (dy / HOUR) * 60, tz) });
      }
    }
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    const rect = cols.current!.getBoundingClientRect();
    const toCol = Math.min(days.length - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * days.length)));
    setDrag({ ...drag, moved: true, toCol, toMin: dropMinute(drag.top, dy) });
  }
  function up(e: PointerEvent) {
    if (pencil) {
      setPencil(null);
      const range = days.includes(pencil.date) && pencilRange(pencil.fromY, gridY(e));
      if (!range) return;
      keepScroll({ days: days.join(), scrollTop: scroller.current!.scrollTop });
      onPencil(pencil.date, hhmm(range.start), hhmm(range.end % DAY));
    }
    if (stretch) {
      setStretch(null);
      if (stretch.moved) swallowClick();
      if (days.includes(stretch.date) && stretch.endsAt.getTime() !== stretch.item.endsAt!.getTime()) onResize(stretch.item, stretch.endsAt);
    }
    if (!drag) return;
    setDrag(null);
    if (!drag.moved) return;
    swallowClick();
    if (drag.toCol === drag.col && drag.toMin === drag.top) return;
    onMove(drag.item, zonedToUtc(days[drag.toCol], hhmm(drag.toMin), tz));
  }
  function swallowClick() {
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false));
  }
  const click = (i: CalendarItem) => {
    if (suppressClick.current) suppressClick.current = false;
    else onOpen(i);
  };

  // An exam cut off at midnight shows only its start; the end would read "12am".
  const endOf = (i: CalendarItem) => (i.isMarker || (i.coursework && utcToZoned(i.endsAt!, tz).time === '00:00') ? null : i.endsAt);
  const spoken = (i: CalendarItem) => [i.isMarker && 'due', formatTime(i.startsAt, tz)].filter(Boolean).join(' ') + (endOf(i) ? ` to ${formatTime(endOf(i)!, tz)}` : '');
  const shown = (i: CalendarItem, sayDue: boolean) => {
    const end = endOf(i);
    const { start, end: rest } = timeParts(formatTime(i.startsAt, tz), end && formatTime(end, tz), !!end && utcToZoned(end, tz).date === utcToZoned(i.startsAt, tz).date);
    return (
      <>
        {i.isMarker && sayDue && <span className="hg-due">Due </span>}
        <span className="hg-start">{start}</span>
        {rest && <span className="hg-end">{rest}</span>}
      </>
    );
  };
  const dragging = drag?.moved ? drag : null;
  const stretched = stretch?.moved && { ...stretch.item, endsAt: stretch.endsAt };
  const pencilled = pencil && pencilRange(pencil.fromY, pencil.toY);
  return (
    <div className="hg" ref={scroller} style={{ '--days': days.length, '--hour': `${HOUR}px` } as CSSProperties}>
      <div className="hg-head">
        <span className="hg-corner" />
        {days.map((date) => {
          const heading = (
            <>
              <span className="day-name">{date === today ? 'Today' : formatDate(date, { weekday: days.length > 1 ? 'short' : 'long' })}<span className="sr-only">,</span></span>
              <span className="when">{formatDate(date, { month: 'short', day: 'numeric' })}</span>
            </>
          );
          return (
            <div key={date} className={`hg-day${date === today ? ' is-today' : ''}`}>
              {onDay ? (
                <button type="button" className={`agenda-date${date === today ? ' is-today' : ''}`} onClick={() => onDay(date)}>{heading}</button>
              ) : (
                <span className={`agenda-date${date === today ? ' is-today' : ''}`}>{heading}</span>
              )}
            </div>
          );
        })}
        {bars.length > 0 && <span className="hg-allday-label" style={{ gridRow: `2 / span ${Math.max(...bars.map((b) => b.row)) + 1}` }}>All day</span>}
        {bars.map(({ item, first, last, row }) => (
          <button
            key={item.key}
            type="button"
            data-item-id={item.itemId}
            data-item-key={item.key}
            className={`hg-span${item.isCompleted ? ' done' : ''}${item.isCompleted && isRecent('struck', item.key) ? ' striking' : ''}${item.date < days[first] ? ' cont-before' : ''}${utcToZoned(new Date(item.endsAt!.getTime() - 1), tz).date > days[last] ? ' cont-after' : ''}`}
            style={{ '--c': item.color, gridRow: row + 2, gridColumn: `${first + 2} / ${last + 3}` } as CSSProperties}
            title={item.title}
            aria-label={`${item.title}, ${formatDateTime(item.startsAt, tz)} to ${formatDateTime(item.endsAt!, tz)}${item.isCompleted ? ', done' : ''}`}
            onClick={() => onOpen(item)}
          >
            <span className="ink">{item.title}</span>
          </button>
        ))}
      </div>
      <div className="hg-body" style={{ height: y(DAY) }}>
        <div className="hg-gutter" aria-hidden="true">
          {Array.from({ length: 23 }, (_, k) => k + 1).map((h) => (
            <span key={h} style={{ top: y(h * 60) }}>{hourLabel(h)}</span>
          ))}
        </div>
        <div className="hg-cols" ref={cols} onPointerMove={move} onPointerUp={up} onPointerCancel={() => (setDrag(null), setPencil(null), setStretch(null))}>
          {days.map((date, c) => (
            <div key={date} className={`hg-col${date === today ? ' is-today' : ''}`} onPointerDown={(e) => startPencil(e, date)}>
              {layout(timed[c], date, tz).map((q) => {
                const pulling = stretched && stretch.date === date && stretched.key === q.item.key;
                const p = pulling ? layout([stretched], date, tz)[0] : q;
                const { item } = p;
                const drags = canMove(item) && !p.before;
                const isNow = date === today && running.includes(item.key);
                const cls = `hg-block${item.isCompleted ? ' done' : ''}${item.isCompleted && isRecent('struck', item.key) ? ' striking' : ''}${drags ? ' draggable' : ''}${dragging?.item.key === item.key ? ' moving' : ''}${pulling ? ' resizing' : ''}${p.before ? ' cont-before' : ''}${p.after ? ' cont-after' : ''}${isNow ? ' is-now' : ''}`;
                const height = y(p.bottom - p.top) - 2;
                const clear = Math.min(height, y(p.clear));
                const share = days.length > 1 ? p.span / p.lanes : 1;
                const narrow = share * 2 <= 1;
                const lane = (p.span / p.lanes) * 100;
                const step = `min(${p.depth * STEP}px, ${lane / 4}%)`;
                const style = {
                  '--c': item.color,
                  '--title-lines': titleLines(clear, rem),
                  '--under': `${Math.max(1, height - clear)}px`,
                  top: y(p.top),
                  height,
                  left: `calc(${(p.lane / p.lanes) * 100}% + ${step} + 2px)`,
                  width: `calc(${lane}% - ${step} - 4px)`,
                } as CSSProperties;
                // Week columns say which day; a due item says if it's overdue.
                const day = days.length > 1 ? (date === today ? 'Today' : formatDate(date, { weekday: 'short' })) : '';
                // The after-midnight part of an overnight event names the day it started on.
                const from = p.before ? `from ${formatDate(item.date, { weekday: 'short' })}` : '';
                const label = [item.title, isNow && 'now', day, from, spoken(item),
                  item.location, item.isCompleted ? 'done' : item.isMarker && item.startsAt < new Date() && 'overdue'].filter(Boolean).join(', ');
                return (
                  <button key={item.key} type="button" className={`${cls}${narrow ? ' narrow' : ''}${share * 3 <= 1 ? ' tight' : ''}${clear < height ? ' covered' : ''}`} data-item-id={item.itemId} data-item-key={item.key} style={style} aria-label={label} onPointerDown={(e) => down(e, p, c)} onClick={() => click(item)}>
                    <span className="hg-title"><span className="ink">{narrow ? shortTitle(item) : item.title}</span></span>
                    <span className="hg-time">{shown(item, days.length === 1 || (!p.depth && p.span === p.lanes))}</span>
                    {item.location && <span className="hg-meta">{item.location}</span>}
                    {canResize(item, date, tz) && <span className="hg-edge" onPointerDown={(e) => grabEnd(e, item, date)} />}
                  </button>
                );
              })}
              {dragging?.toCol === c && (
                <div className="hg-block hg-ghost" style={{ '--c': dragging.item.color, top: y(dragging.toMin), height: y(dragging.item.isMarker ? MIN_BLOCK : Math.max(MIN_BLOCK, (dragging.item.endsAt!.getTime() - dragging.item.startsAt.getTime()) / 60_000)) - 2, '--title-lines': 1 } as CSSProperties}>
                  <span className="hg-title">{dragging.item.title}</span>
                  <span className="hg-time">{formatTime(zonedToUtc(days[c], hhmm(dragging.toMin), tz), tz)}</span>
                </div>
              )}
              {pencilled && pencil.date === date && (
                <div className={`hg-block hg-ghost hg-pencil${pencilled.end - pencilled.start < 60 ? ' short' : ''}${pencilled.end - pencilled.start === SNAP ? ' tiny' : ''}`} style={{ top: y(pencilled.start), height: y(pencilled.end - pencilled.start) - 2 }} aria-hidden="true">
                  <span className="hg-time">{rangeLabel(pencilled.start, pencilled.end)}</span>
                </div>
              )}
              {date === today && !running.length && <div className="hg-now" style={{ top: y(nowMin) }}><span className="sr-only">Now, {formatTime(now, tz)}</span></div>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
