import type { CSSProperties, PointerEvent } from 'react';
import { formatDate, formatTime } from '../../lib/format';
import { isRecent } from '../../lib/recent';
import type { CalendarItem } from './build-items';
import type { Segment } from './month-spans';

// "MATH 2331 Linear Algebra" → "MATH 2331": a narrow grid cell fits the code, and it's what students call the class.
const COURSE_CODE = /^[A-Z]{2,5} ?\d{3,4}[A-Z]?\b/;

export const shortTitle = (item: CalendarItem) => (item.type === 'class' ? (item.title.match(COURSE_CODE)?.[0] ?? item.title) : item.title);

/** One item in the laptop month grid: just its name, tinted with its color, cut off with "…" inside the cell. */
export function ItemChip({ item, segment, hovered, date, tz, onOpen, onGrab, lifted }: {
  item: CalendarItem;
  segment?: Segment<CalendarItem>;
  hovered?: boolean;
  /** The grid day it sits on, named in the label because the day number is out of the Tab order. */
  date: string;
  tz: string;
  onOpen: (i: CalendarItem) => void;
  onGrab?: (e: PointerEvent) => void;
  lifted?: boolean;
}) {
  const day = formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' });
  const time = formatTime(item.startsAt, tz);
  // The time isn't shown, but a screen reader still hears it.
  const runs = !segment ? '' : date > segment.first ? `, continued from ${formatDate(segment.first, { weekday: 'short', month: 'short', day: 'numeric' })}` : `, through ${formatDate(segment.last, { weekday: 'short', month: 'short', day: 'numeric' })}`;
  const label = item.isMarker
    ? `${item.title}, due ${day} ${time}${item.isCompleted ? ', done' : item.startsAt < new Date() ? ', overdue' : ''}`
    : `${item.title}, ${day} ${item.date < date ? 'all day' : time}${runs}${item.isCompleted ? ', done' : ''}`;
  const name = <span className="chip-text"><span className="ink">{shortTitle(item)}</span></span>;
  return (
    <button type="button" className={`chip${segment ? ` span${segment.head ? ' head' : ''}${hovered ? ' hovered' : ''}` : ''}${item.isCompleted ? ' done' : ''}${item.isCompleted && isRecent('struck', item.key) ? ' striking' : ''}${onGrab ? ' draggable' : ''}${lifted ? ' moving' : ''}`} data-item-id={segment ? undefined : item.itemId} data-item-key={item.key} style={{ '--c': item.color, '--days': segment?.days } as CSSProperties} tabIndex={segment && !segment.head ? -1 : undefined} onPointerDown={onGrab} onClick={() => onOpen(item)} title={item.title} aria-label={label}>
      {!segment ? name : segment.head ? (
        <span className={`span-run${segment.before ? ' before' : ''}${segment.after ? ' after' : ''}`} data-item-id={item.itemId}>
          {segment.before && <i className="span-from" />}
          {name}
          <i className="span-line" />
          <i className="span-end" />
        </span>
      ) : <span className="sr-only">{item.title}</span>}
    </button>
  );
}
