import { formatTime } from '../../lib/format';
import type { CalendarItem } from './build-items';

/** One item in a view: blocks are filled with the color; due-time items are small markers. */
export function ItemChip({ item, tz, onOpen, showTime = true }: { item: CalendarItem; tz: string; onOpen: (i: CalendarItem) => void; showTime?: boolean }) {
  const cls = ['chip', item.isMarker ? 'marker' : 'block', item.isCompleted ? 'done' : ''].join(' ');
  const style = item.isMarker ? { borderLeftColor: item.color } : { background: item.color };
  return (
    <button type="button" className={cls} style={style} onClick={() => onOpen(item)} title={item.title}>
      {item.isMarker && <span className="dot" style={{ background: item.color }} />}
      {showTime && <span className="chip-time">{formatTime(item.startsAt, tz)}</span>} {item.title}
    </button>
  );
}
