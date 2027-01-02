import type { CSSProperties, PointerEvent } from 'react';
import { formatDate, formatTime } from '../../lib/format';
import { isRecent } from '../../lib/recent';
import { isAllDay, type CalendarItem } from './build-items';

// "MATH 2331 Linear Algebra" → "MATH 2331": a narrow grid cell fits the code, and it's what students call the class.
const COURSE_CODE = /^[A-Z]{2,5} ?\d{3,4}[A-Z]?\b/;

export const shortTitle = (item: CalendarItem) => (item.type === 'class' ? (item.title.match(COURSE_CODE)?.[0] ?? item.title) : item.title);

export const timeOnDay = (item: CalendarItem, date: string, tz: string) =>
  item.date === date ? formatTime(item.startsAt, tz) : isAllDay(item.startsAt, item.endsAt, tz) ? 'all day' : '12am';

/** One item in the laptop month grid: just its name, tinted with its color, cut off with "…" inside the cell. */
export function ItemChip({ item, date, tz, onOpen, onGrab, lifted, timed }: {
  item: CalendarItem;
  /** The grid day it sits on, named in the label because the day number is out of the Tab order. */
  date: string;
  tz: string;
  onOpen: (i: CalendarItem) => void;
  onGrab?: (e: PointerEvent) => void;
  lifted?: boolean;
  timed?: boolean;
}) {
  const day = formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' });
  const time = formatTime(item.startsAt, tz);
  // The time isn't shown, but a screen reader still hears it.
  const label = item.isMarker
    ? `${item.title}, due ${day} ${time}${item.isCompleted ? ', done' : item.startsAt < new Date() ? ', overdue' : ''}`
    : `${item.title}, ${day} ${timeOnDay(item, date, tz)}${item.isCompleted ? ', done' : ''}`;
  const shown = item.isMarker ? `Due ${time}` : timeOnDay(item, date, tz);
  return (
    <button type="button" className={`chip${item.isCompleted ? ' done' : ''}${item.isCompleted && isRecent('struck', item.key) ? ' striking' : ''}${onGrab ? ' draggable' : ''}${lifted ? ' moving' : ''}`} data-item-id={item.itemId} data-item-key={item.key} style={{ '--c': item.color } as CSSProperties} onPointerDown={onGrab} onClick={() => onOpen(item)} title={item.title} aria-label={label}>
      {timed && <span className="chip-time">{shown}</span>}
      <span className="chip-text"><span className="ink">{timed ? item.title : shortTitle(item)}</span></span>
    </button>
  );
}
