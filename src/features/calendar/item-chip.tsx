import type { CSSProperties } from 'react';
import { CheckRing } from '../../components/check-ring';
import { formatDate, formatTime } from '../../lib/format';
import type { CalendarItem } from './build-items';

// "MATH 2331 Linear Algebra" → "MATH 2331": a narrow grid cell fits the code, and it's what students call the class.
const COURSE_CODE = /^[A-Z]{2,5} ?\d{3,4}[A-Z]?\b/;

/** One item in the laptop month grid: blocks are tinted with the color; due items have a ring that marks them done. */
export function ItemChip({ item, date, tz, onOpen, onToggle }: {
  item: CalendarItem;
  /** The grid day it sits on, named in the label because the day number is out of the Tab order. */
  date: string;
  tz: string;
  onOpen: (i: CalendarItem) => void;
  onToggle: (i: CalendarItem, done: boolean) => void;
}) {
  const style = { '--c': item.color } as CSSProperties;
  const title = item.type === 'class' ? (item.title.match(COURSE_CODE)?.[0] ?? item.title) : item.title;
  const time = formatTime(item.startsAt, tz);
  const day = formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' });
  if (item.isMarker) {
    return (
      <div className={`chip marker${item.isCompleted ? ' done' : ''}`} style={style}>
        <button type="button" className="chip-ring" aria-label={item.isCompleted ? `Mark ${item.title} not done` : `Mark ${item.title} done`} onClick={() => onToggle(item, !item.isCompleted)}>
          <CheckRing done={item.isCompleted} />
        </button>
        <button type="button" className="chip-open" title={item.title} aria-label={`${item.title}, due ${day} ${time}${item.isCompleted ? ', done' : item.startsAt < new Date() ? ', overdue' : ''}`} onClick={() => onOpen(item)}>
          <span className="chip-text">{item.title}</span>
        </button>
      </div>
    );
  }
  return (
    <button type="button" className={`chip block${item.isCompleted ? ' done' : ''}`} style={style} onClick={() => onOpen(item)} title={item.title} aria-label={`${day} ${time}, ${item.title}${item.isCompleted ? ', done' : ''}`}>
      <span className="chip-text"><span className="chip-time">{time}</span>{title}</span>
    </button>
  );
}
