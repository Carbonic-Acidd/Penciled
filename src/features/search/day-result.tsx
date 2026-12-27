import type { CSSProperties } from 'react';
import { todayIn } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { formatDate, formatTime } from '../../lib/format';
import { isAllDay, type CalendarData, type CalendarItem } from '../../lib/build-items';
import { findDay, itemsOn } from './find-day';

export type DayRow = { key: string; href: string } & (
  | { kind: 'month'; month: string }
  | { kind: 'day'; date: string; items: CalendarItem[] }
  | { kind: 'item'; date: string; item: CalendarItem }
);

export function dayRows(query: string, data: CalendarData, { tz, now, view, gone }: { tz: string; now: Date; view: string; gone: ReadonlySet<string> }): DayRow[] {
  const today = todayIn(tz, now);
  const found = findDay(query, today);
  if (!found) return [];
  if (found.kind === 'month') {
    const date = today.startsWith(found.month) ? today : `${found.month}-01`;
    return [{ kind: 'month', key: `month:${found.month}`, href: `/?view=month&date=${date}`, month: found.month }];
  }
  const { date } = found;
  const items = itemsOn(data, date, tz).filter((i) => !gone.has(i.itemId));
  const heading: DayRow = { kind: 'day', key: `day:${date}`, href: `/?view=day&date=${date}`, date, items };
  return [heading, ...items.map((item): DayRow => ({ kind: 'item', key: `day:${item.key}`, href: `/?view=${view}&date=${date}&open=${item.key}`, date, item }))];
}

function timeOf(item: CalendarItem, date: string, tz: string): string {
  if (isAllDay(item.startsAt, item.endsAt, tz)) return 'All day';
  return item.date < date ? '12am' : formatTime(item.startsAt, tz);
}

export function DayResult({ row, tz, now, ...props }: { row: DayRow; tz: string; now: Date; id: string; selected: boolean; onClick: () => void }) {
  const today = todayIn(tz, now);
  const li = { id: props.id, role: 'option', 'aria-selected': props.selected, onClick: props.onClick };
  const otherYear = (date: string) => date.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' as const };

  if (row.kind === 'month') {
    return (
      <li {...li} className="agenda-item" style={{ '--c': 'var(--accent)' } as CSSProperties}>
        <span className="edge" />
        <span className="agenda-open"><span className="what"><span className="title">{formatDate(`${row.month}-01`, { month: 'long', year: 'numeric' })}</span></span></span>
      </li>
    );
  }

  if (row.kind === 'item') {
    const { item, date } = row;
    return (
      <li {...li} className={`agenda-item find-planned${item.isCompleted ? ' done' : ''}`} style={{ '--c': item.color } as CSSProperties}>
        <span className="edge" />
        <span className="agenda-open">
          <span className="agenda-time">{timeOf(item, date, tz)}</span>
          <span className="what">
            <span className="title"><span className="ink">{item.title}</span>{item.isCompleted && <span className="sr-only">, done</span>}</span>
            {item.isMarker && <span className="meta">{item.cls ? `Due, ${item.cls.name}` : 'Due'}</span>}
          </span>
        </span>
      </li>
    );
  }

  const { date, items } = row;
  const isToday = date === today;
  const name = formatDate(date, { weekday: 'long' });
  const when = formatDate(date, { month: 'short', day: 'numeric', ...otherYear(date) });

  return (
    <li {...li} className="agenda-item find-heading">
      <span className="agenda-open">
        <span className="what">
          <span className={`agenda-date${isToday ? ' is-today' : ''}`}>
            <span className="day-name">{name}<span className="sr-only">,</span></span>{' '}
            <span className="when">{when}</span>
          </span>
          {!items.length && <span className="meta">Nothing planned</span>}
        </span>
        <Icon name="right" />
      </span>
    </li>
  );
}
