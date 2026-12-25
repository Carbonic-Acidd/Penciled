import { useEffect, useReducer, useRef, type CSSProperties, type ReactNode, type TouchEvent } from 'react';
import { addDays, utcToZoned } from '../../../shared/time';
import { formatDate, formatDateTime, formatTime } from '../../lib/format';
import { isRecent } from '../../lib/recent';
import { isAllDay, type CalendarItem } from './build-items';
import { nextUp } from './next-up';

const KIND: Record<string, string> = { assignment: 'Assignment', quiz: 'Quiz', project: 'Project' };
const SWIPE_DONE = 80;

/**
 * A row you can swipe right to toggle done (phone). A horizontal swipe here doesn't reach the page's
 * swipe-to-change-period handler; vertical scrolling is left alone.
 */
function SwipeRow({ className, style, itemId, onSwipe, children }: { className: string; style: CSSProperties; itemId: string; onSwipe: () => void; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number; mode: 'unknown' | 'swipe' | 'scroll' } | null>(null);
  const dx = useRef(0);
  const set = (px: number) => {
    dx.current = px;
    row.current?.style.setProperty('--dx', `${px}px`);
    row.current?.classList.toggle('swiping', px > 0);
    row.current?.classList.toggle('armed', px >= SWIPE_DONE);
  };
  const onTouchStart = (e: TouchEvent) => (start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, mode: 'unknown' });
  const onTouchMove = (e: TouchEvent) => {
    const s = start.current;
    if (!s) return;
    const x = e.touches[0].clientX - s.x;
    const y = e.touches[0].clientY - s.y;
    if (s.mode === 'unknown' && Math.max(Math.abs(x), Math.abs(y)) > 10) s.mode = Math.abs(x) > Math.abs(y) && x > 0 ? 'swipe' : 'scroll';
    if (s.mode === 'swipe') set(Math.min(Math.max(x, 0), 140));
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (start.current?.mode === 'swipe') {
      e.stopPropagation();
      if (dx.current >= SWIPE_DONE) onSwipe();
    }
    start.current = null;
    set(0);
  };
  return (
    <div ref={row} className={className} style={style} data-item-id={itemId} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
      {children}
    </div>
  );
}

function useMinuteTick(on: boolean) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      timer = setTimeout(() => {
        tick();
        wait();
      }, 60_000 - (Date.now() % 60_000));
    };
    const onShow = () => document.visibilityState === 'visible' && tick();
    wait();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [on]);
}

function DayRows({ items, isToday, children: rows }: { items: CalendarItem[]; isToday: boolean; children: ReactNode[] }) {
  useMinuteTick(isToday);
  const next = isToday ? nextUp(items, new Date()) : null;
  if (!next) return rows;
  return [
    ...rows.slice(0, next.index),
    <p key="now" className="agenda-now">
      <span className="sr-only">Now. Next up </span>
      {next.name && <span className="name">{next.name} </span>}
      <span className="wait">{next.wait}</span>
    </p>,
    ...rows.slice(next.index),
  ];
}

/**
 * Agenda: each day's items in time order. Used under the phone month grid, for week (stacked on phones,
 * 7 columns on wide screens) and day views. Tap a row for its sheet (Mark done is there); swipe a row right to
 * mark it done or not done.
 */
export function Agenda(props: {
  days: string[];
  today: string;
  byDate: Map<string, CalendarItem[]>;
  tz: string;
  onOpen: (i: CalendarItem) => void;
  onToggle: (i: CalendarItem, done: boolean) => void;
  onDay?: (date: string) => void;
  className?: string;
  /** "Tomorrow"/"Yesterday" instead of weekday names (not in week columns, where weekdays read better). */
  relative?: boolean;
  /** Day view already names the day in the page title. */
  headings?: boolean;
}) {
  const { days, today, byDate, tz, onOpen, onToggle, onDay, className, relative = true, headings = true } = props;
  const name = (d: string) => (d === today ? 'Today' : !relative ? null : d === addDays(today, 1) ? 'Tomorrow' : d === addDays(today, -1) ? 'Yesterday' : null);
  return (
    <div className={className} data-settle>
      {days.map((date) => {
        const items = byDate.get(date) ?? [];
        const label = name(date);
        const heading = (
          <>
            <span className="day-name">{label ?? formatDate(date, { weekday: 'long' })}<span className="sr-only">,</span></span>
            <span className="when">{formatDate(date, { month: 'short', day: 'numeric' })}</span>
          </>
        );
        return (
          <section key={date} className={`agenda-day${items.length ? '' : ' quiet'}${date === today ? ' is-today' : ''}`}>
            <h2 className={headings ? 'agenda-heading' : 'sr-only'}>
              {onDay ? (
                <button type="button" className={`agenda-date${date === today ? ' is-today' : ''}`} onClick={() => onDay(date)}>{heading}</button>
              ) : (
                <span className={`agenda-date${date === today ? ' is-today' : ''}`}>{heading}</span>
              )}
            </h2>
            <DayRows items={items} isToday={date === today}>{items.map((i) => (
              <SwipeRow key={i.key} className={`agenda-item${i.isCompleted ? ' done' : ''}${i.isCompleted && isRecent('struck', i.key) ? ' striking' : ''}`} style={{ '--c': i.color } as CSSProperties} itemId={i.itemId} onSwipe={() => onToggle(i, !i.isCompleted)}>
                <span className="edge" />
                <button type="button" className="agenda-open" onClick={() => onOpen(i)}>
                  {/* The part of an overnight item after midnight starts at 12am; a span of days is all day. */}
                  <span className="agenda-time">{i.date < date ? (isAllDay(i.startsAt, i.endsAt, tz) ? 'All day' : '12am') : formatTime(i.startsAt, tz)}</span>
                  <span className="what">
                    <span className="title"><span className="ink">{i.title}</span>{i.isCompleted && <span className="sr-only">, done</span>}</span>
                    <span className="meta">
                      {i.isMarker
                        ? `${KIND[i.type]} due${i.cls ? `, ${i.cls.name}` : ''}`
                        : [i.endsAt && !(i.coursework && utcToZoned(i.endsAt, tz).time === '00:00') && (isAllDay(i.startsAt, i.endsAt, tz) ? `until ${formatDateTime(i.endsAt, tz)}` : `until ${formatTime(i.endsAt, tz)}`), i.location].filter(Boolean).join(', ')}
                    </span>
                  </span>
                </button>
              </SwipeRow>
            ))}</DayRows>
            {!items.length && <p className="agenda-empty">Nothing planned</p>}
          </section>
        );
      })}
    </div>
  );
}
