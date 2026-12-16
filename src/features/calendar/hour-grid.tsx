import { useEffect, useLayoutEffect, useReducer, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { utcToZoned, zonedToUtc } from '../../../shared/time';
import { CheckRing } from '../../components/check-ring';
import { formatDate, formatTime } from '../../lib/format';
import type { CalendarItem } from './build-items';

const HOUR = 48; // px per hour
const MARKER_MIN = 30; // minutes of height a due marker takes
const SNAP = 15;

const minutesOf = (d: Date, tz: string) => {
  const [h, m] = utcToZoned(d, tz).time.split(':').map(Number);
  return h * 60 + m;
};
const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 || h === 24 ? 'am' : 'pm'}`;
/** Multi-day spans and the after-midnight part of overnight items go in the strip under the headers. */
const inStrip = (i: CalendarItem, date: string) => i.date < date || (!!i.endsAt && i.endsAt.getTime() - i.startsAt.getTime() >= 86_400_000);
/** Classes and weekly events are series; moving one occurrence would move them all. */
const canDrag = (i: CalendarItem) => i.type !== 'class' && i.event?.repeat !== 'weekly';

type Placed = { item: CalendarItem; top: number; bottom: number; lane: number; lanes: number };

/** Lay out one day's timed items in minutes from midnight; overlapping items share the width in lanes. */
function layout(items: CalendarItem[], tz: string, endMin: number): Placed[] {
  const placed = items
    .map((item) => {
      const start = minutesOf(item.startsAt, tz);
      if (item.isMarker) {
        const top = Math.min(start, endMin - MARKER_MIN); // an 11:59pm deadline sits at the bottom
        return { item, top, bottom: top + MARKER_MIN, lane: 0, lanes: 1 };
      }
      const sameDay = item.endsAt && utcToZoned(item.endsAt, tz).date === item.date;
      const end = sameDay ? minutesOf(item.endsAt!, tz) : 24 * 60;
      return { item, top: start, bottom: Math.max(end, start + 20), lane: 0, lanes: 1 };
    })
    .sort((a, b) => a.top - b.top || b.bottom - a.bottom);
  let cluster: Placed[] = [];
  let clusterEnd = -1;
  const close = () => cluster.forEach((p) => (p.lanes = Math.max(...cluster.map((q) => q.lane)) + 1));
  for (const p of placed) {
    if (p.top >= clusterEnd) {
      close();
      cluster = [];
    }
    const used = new Set(cluster.filter((q) => q.bottom > p.top).map((q) => q.lane));
    while (used.has(p.lane)) p.lane++;
    cluster.push(p);
    clusterEnd = Math.max(clusterEnd, p.bottom);
  }
  close();
  return placed;
}

type Drag = { item: CalendarItem; x: number; y: number; top: number; col: number; moved: boolean; toCol: number; toMin: number };

/**
 * Laptop week/day hour grid. Blocks are placed by time; due items are a ring at their due time.
 * One-off events and coursework can be dragged (mouse) to a new time or day, snapping to 15 minutes.
 */
export function HourGrid(props: {
  days: string[];
  today: string;
  byDate: Map<string, CalendarItem[]>;
  tz: string;
  onOpen: (i: CalendarItem) => void;
  onToggle: (i: CalendarItem, done: boolean) => void;
  onMove: (i: CalendarItem, start: Date) => void;
  onDay?: (date: string) => void;
}) {
  const { days, today, byDate, tz, onOpen, onToggle, onMove, onDay } = props;
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);
  const [drag, setDrag] = useState<Drag | null>(null);
  const suppressClick = useRef(false);
  const scroller = useRef<HTMLDivElement>(null);
  const cols = useRef<HTMLDivElement>(null);

  const strip = days.map((d) => (byDate.get(d) ?? []).filter((i) => inStrip(i, d)));
  const timed = days.map((d) => (byDate.get(d) ?? []).filter((i) => !inStrip(i, d)));
  const all = timed.flat();
  const startHour = Math.min(8, ...all.map((i) => Math.floor(minutesOf(i.startsAt, tz) / 60)));
  const endHour = Math.max(21, ...all.map((i) => {
    if (i.isMarker) return Math.min(23, Math.floor(minutesOf(i.startsAt, tz) / 60) + 1); // 11pm deadlines don't stretch the grid
    return i.endsAt && utcToZoned(i.endsAt, tz).date === i.date ? Math.ceil(minutesOf(i.endsAt, tz) / 60) : 24;
  }));
  const startMin = startHour * 60;
  const endMin = endHour * 60;
  const y = (min: number) => ((min - startMin) / 60) * HOUR;
  const nowMin = minutesOf(new Date(), tz);

  // Open scrolled to now (or 8am), with an hour of context above.
  useLayoutEffect(() => {
    const target = days.includes(today) ? nowMin : 8 * 60;
    if (scroller.current) scroller.current.scrollTop = Math.max(0, y(target) - HOUR);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the period or grid start changes
  }, [days[0], startHour]);

  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      suppressClick.current = true;
      setDrag(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [drag]);

  function down(e: PointerEvent, p: Placed, col: number) {
    suppressClick.current = false;
    if (e.pointerType !== 'mouse' || e.button !== 0 || !canDrag(p.item)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const top = minutesOf(p.item.startsAt, tz); // a marker pinned to the bottom still moves from its real due time
    setDrag({ item: p.item, x: e.clientX, y: e.clientY, top, col, moved: false, toCol: col, toMin: top });
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    const rect = cols.current!.getBoundingClientRect();
    const toCol = Math.min(days.length - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * days.length)));
    const raw = Math.round((drag.top + (dy / HOUR) * 60) / SNAP) * SNAP;
    const toMin = Math.min(Math.max(raw, startMin), endMin - SNAP);
    setDrag({ ...drag, moved: true, toCol, toMin });
  }
  function up() {
    if (!drag) return;
    setDrag(null);
    if (!drag.moved) return;
    suppressClick.current = true; // swallow the click that follows this pointerup
    setTimeout(() => (suppressClick.current = false));
    if (drag.toCol === drag.col && drag.toMin === drag.top) return;
    onMove(drag.item, zonedToUtc(days[drag.toCol], hhmm(drag.toMin), tz));
  }
  const click = (i: CalendarItem) => {
    if (suppressClick.current) suppressClick.current = false;
    else onOpen(i);
  };

  const dragging = drag?.moved ? drag : null;
  return (
    <div className="hg" ref={scroller} style={{ '--days': days.length } as CSSProperties}>
      <div className="hg-head">
        <span className="hg-corner" />
        {days.map((date, c) => {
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
              {strip[c].map((i) => (
                <button key={i.key} type="button" className={`chip block${i.isCompleted ? ' done' : ''}`} style={{ '--c': i.color } as CSSProperties} title={i.title} onClick={() => onOpen(i)}>
                  <span className="chip-text">{i.title}</span>{i.isCompleted && <span className="sr-only">, done</span>}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      <div className="hg-body" style={{ height: y(endMin) }}>
        <div className="hg-gutter" aria-hidden="true">
          {Array.from({ length: endHour - startHour }, (_, k) => startHour + k).map((h) => (
            <span key={h} style={{ top: y(h * 60) }}>{h === startHour ? '' : hourLabel(h)}</span>
          ))}
        </div>
        <div className="hg-cols" ref={cols} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setDrag(null)}>
          {days.map((date, c) => (
            <div key={date} className={`hg-col${date === today ? ' is-today' : ''}`}>
              {layout(timed[c], tz, endMin).map((p) => {
                const { item } = p;
                const isDragged = dragging?.item.key === item.key;
                const style = {
                  '--c': item.color,
                  top: y(p.top),
                  height: y(p.bottom) - y(p.top) - 2,
                  left: `calc(${(p.lane / p.lanes) * 100}% + 2px)`,
                  width: `calc(${100 / p.lanes}% - 4px)`,
                } as CSSProperties;
                const cls = `${item.isCompleted ? ' done' : ''}${canDrag(item) ? ' draggable' : ''}${isDragged ? ' moving' : ''}`;
                // Week columns say which day; a due item says if it's overdue.
                const day = days.length > 1 ? (date === today ? 'Today' : formatDate(date, { weekday: 'short' })) : '';
                const label = item.isMarker
                  ? `${item.title}, due ${day ? `${day} ` : ''}${formatTime(item.startsAt, tz)}${item.isCompleted ? ', done' : item.startsAt < new Date() ? ', overdue' : ''}`
                  : [day, `${formatTime(item.startsAt, tz)}${item.endsAt ? ` to ${formatTime(item.endsAt, tz)}` : ''}`, item.title, item.isCompleted && 'done'].filter(Boolean).join(', ');
                const handlers = { onPointerDown: (e: PointerEvent) => down(e, p, c), onClick: () => click(item), 'aria-label': label };
                return item.isMarker ? (
                  <div key={item.key} className={`hg-marker${cls}`} style={style}>
                    <button type="button" className="chip-ring" aria-label={item.isCompleted ? `Mark ${item.title} not done` : `Mark ${item.title} done`} onClick={() => onToggle(item, !item.isCompleted)}>
                      <CheckRing done={item.isCompleted} />
                    </button>
                    <button type="button" className="hg-open" {...handlers}>
                      <span className="hg-title">{item.title}</span>
                    </button>
                  </div>
                ) : (
                  <button key={item.key} type="button" className={`hg-block${cls}`} style={style} {...handlers}>
                    <span className="hg-time">{formatTime(item.startsAt, tz)}</span>
                    <span className="hg-title">{item.title}</span>
                    {item.location && <span className="hg-meta">{item.location}</span>}
                  </button>
                );
              })}
              {dragging?.toCol === c && (
                <div className="hg-ghost" style={{ '--c': dragging.item.color, top: y(dragging.toMin), height: y(dragging.toMin + (dragging.item.isMarker ? MARKER_MIN : (dragging.item.endsAt!.getTime() - dragging.item.startsAt.getTime()) / 60_000)) - y(dragging.toMin) - 2 } as CSSProperties}>
                  <span className="hg-time">{formatTime(zonedToUtc(days[c], hhmm(dragging.toMin), tz), tz)}</span>
                  <span className="hg-title">{dragging.item.title}</span>
                </div>
              )}
              {date === today && nowMin >= startMin && nowMin <= endMin && <div className="hg-now" style={{ top: y(nowMin) }} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
