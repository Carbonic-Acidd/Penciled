import type { CSSProperties, ReactNode } from 'react';
import { addDays, utcToZoned, wholeDays } from '../../../shared/time';
import { formatDate, formatDateTime, formatTime } from '../../lib/format';
import { isRecent } from '../../lib/recent';
import { isAllDay, type CalendarItem } from './build-items';
import { nowAt, useNow } from './now';
import { SwipeRow } from './swipe-row';

const KIND: Record<string, string> = { assignment: 'Assignment', quiz: 'Quiz', project: 'Project' };

function startLabel(i: CalendarItem, date: string, tz: string): string {
  const startedBefore = i.date < date;
  if (wholeDays(i.startsAt, i.endsAt, tz) || (startedBefore && isAllDay(i.startsAt, i.endsAt, tz))) return 'All day';
  return startedBefore ? '12am' : formatTime(i.startsAt, tz);
}

function endLabel(i: CalendarItem, date: string, tz: string): string | false {
  if (!i.endsAt || (i.coursework && utcToZoned(i.endsAt, tz).time === '00:00')) return false;
  const days = wholeDays(i.startsAt, i.endsAt, tz);
  if (days) return days.to > date && `until ${formatDate(days.to)}`;
  return `until ${isAllDay(i.startsAt, i.endsAt, tz) ? formatDateTime(i.endsAt, tz) : formatTime(i.endsAt, tz)}`;
}

function withNowGap(rows: ReactNode[], gap: number | null | undefined, time: string): ReactNode[] {
  if (typeof gap !== 'number') return rows;
  return [
    ...rows.slice(0, gap),
    <p key="now" className="now-gap"><span className="sr-only">Now, {time}</span></p>,
    ...rows.slice(gap),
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
  const now = useNow();
  const time = formatTime(now, tz);
  const name = (d: string) => (d === today ? 'Today' : !relative ? null : d === addDays(today, 1) ? 'Tomorrow' : d === addDays(today, -1) ? 'Yesterday' : null);
  return (
    <div className={className} data-settle>
      {days.map((date) => {
        const items = byDate.get(date) ?? [];
        const label = name(date);
        const at = date === today ? nowAt(items, now, tz) : null;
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
            {withNowGap(items.map((i) => (
              <SwipeRow key={i.key} className={`agenda-item${i.isCompleted && isRecent('struck', i.key) ? ' striking' : ''}${at?.running.includes(i.key) ? ' is-now' : ''}`} style={{ '--c': i.color } as CSSProperties} itemId={i.itemId} done={i.isCompleted} onSwipe={(done) => onToggle(i, done)}>
                <span className="edge" />
                <button type="button" className="agenda-open" onClick={() => onOpen(i)}>
                  {/* The part of an overnight item after midnight starts at 12am; a span of days is all day. */}
                  <span className="agenda-time">{startLabel(i, date, tz)}{at?.running.includes(i.key) && <span className="sr-only">, now </span>}</span>
                  <span className="what">
                    <span className="title"><span className="ink">{i.title}</span>{i.isCompleted && <span className="sr-only">, done</span>}</span>
                    <span className="meta">
                      {i.isMarker
                        ? `${KIND[i.type]} due${i.cls ? `, ${i.cls.name}` : ''}`
                        : [endLabel(i, date, tz), i.location].filter(Boolean).join(', ')}
                    </span>
                  </span>
                </button>
              </SwipeRow>
            )), at?.gap, time)}
            {!items.length && <p className="agenda-empty">Nothing planned</p>}
          </section>
        );
      })}
    </div>
  );
}
