import type { CSSProperties } from 'react';
import { formatDate, formatTime } from '../../lib/format';
import { isRecent } from '../../lib/recent';
import type { CalendarItem } from './build-items';
import { Tick, tickKey } from './tick';

// "MATH 2331 Linear Algebra" → "MATH 2331": a narrow grid cell fits the code, and it's what students call the class.
const COURSE_CODE = /^[A-Z]{2,5} ?\d{3,4}[A-Z]?\b/;

/** One item in the laptop month grid: just its name, tinted with its color, cut off with "…" inside the cell. */
export function ItemChip({ item, date, tz, onOpen, onToggle }: {
  item: CalendarItem;
  /** The grid day it sits on, named in the label because the day number is out of the Tab order. */
  date: string;
  tz: string;
  onOpen: (i: CalendarItem) => void;
  onToggle: (i: CalendarItem) => void;
}) {
  const title = item.type === 'class' ? (item.title.match(COURSE_CODE)?.[0] ?? item.title) : item.title;
  const day = formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' });
  const time = formatTime(item.startsAt, tz);
  // The time isn't shown, but a screen reader still hears it.
  const label = item.isMarker
    ? `${item.title}, due ${day} ${time}${item.isCompleted ? ', done' : item.startsAt < new Date() ? ', overdue' : ''}`
    : `${item.title}, ${day} ${item.date < date ? 'all day' : time}${item.isCompleted ? ', done' : ''}`; // later days of a span don't repeat its start time
  return (
    <div className="tickable">
      <button type="button" className={`chip${item.isCompleted ? ' done' : ''}${item.isCompleted && isRecent('struck', item.key) ? ' striking' : ''}`} data-item-id={item.itemId} style={{ '--c': item.color } as CSSProperties} onClick={() => onOpen(item)} title={item.title} aria-label={label} {...tickKey(() => onToggle(item))}>
        <span className="chip-text"><span className="ink">{title}</span></span>
      </button>
      <Tick done={item.isCompleted} onToggle={() => onToggle(item)} />
    </div>
  );
}
