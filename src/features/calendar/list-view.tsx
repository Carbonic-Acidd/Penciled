import type { CSSProperties } from 'react';
import { addDays } from '../../../shared/time';
import { formatDate, formatDateTime, formatTime } from '../../lib/format';
import type { CalendarItem } from './build-items';

const isMultiDay = (i: CalendarItem) => !!i.endsAt && i.endsAt.getTime() - i.startsAt.getTime() >= 86_400_000;

/**
 * Agenda: each day's items in time order. Used under the phone month grid, for week (stacked on phones,
 * 7 columns on wide screens) and day views. Due items get a ring that marks them done in one tap.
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
    <div className={className}>
      {days.map((date) => {
        const items = byDate.get(date) ?? [];
        const label = name(date);
        const heading = (
          <>
            <span className="day-name">{label ?? formatDate(date, { weekday: 'long' })}</span>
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
            {items.map((i) => (
              <div key={i.key} className={`agenda-item${i.isMarker ? ' marker' : ''}${i.isCompleted ? ' done' : ''}`} style={{ '--c': i.color } as CSSProperties}>
                {i.isMarker ? (
                  <button type="button" className="ring-btn" aria-label={i.isCompleted ? `Mark ${i.title} not done` : `Mark ${i.title} done`} aria-pressed={i.isCompleted} onClick={() => onToggle(i, !i.isCompleted)}>
                    <span className="ring" />
                  </button>
                ) : (
                  <span className="edge" />
                )}
                <button type="button" className="agenda-open" onClick={() => onOpen(i)}>
                  {!i.isMarker && <span className="agenda-time">{i.date < date ? 'All day' : formatTime(i.startsAt, tz)}</span>}
                  <span className="what">
                    <span className="title">{i.title}</span>
                    <span className="meta">
                      {i.isMarker
                        ? `Due ${formatTime(i.startsAt, tz)}${i.cls ? `, ${i.cls.name}` : ''}`
                        : [i.endsAt && (isMultiDay(i) ? `until ${formatDateTime(i.endsAt, tz)}` : `until ${formatTime(i.endsAt, tz)}`), i.location].filter(Boolean).join(', ')}
                    </span>
                  </span>
                </button>
              </div>
            ))}
            {!items.length && <p className="agenda-empty">Nothing planned</p>}
          </section>
        );
      })}
    </div>
  );
}
