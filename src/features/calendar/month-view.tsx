import { dateRange } from '../../../shared/time';
import { WEEKDAY_NAMES } from '../../lib/format';
import type { CalendarItem } from './build-items';
import { ItemChip } from './item-chip';

const MAX_PER_DAY = 4;

export function MonthView(props: {
  from: string;
  to: string;
  month: string;
  today: string;
  byDate: Map<string, CalendarItem[]>;
  tz: string;
  onOpen: (i: CalendarItem) => void;
  onDay: (date: string) => void;
}) {
  const { from, to, month, today, byDate, tz, onOpen, onDay } = props;
  return (
    <div className="month">
      {WEEKDAY_NAMES.map((d) => (
        <div key={d} className="month-head">{d}</div>
      ))}
      {dateRange(from, to).map((date) => {
        const items = byDate.get(date) ?? [];
        return (
          <div key={date} className={`month-cell${date.slice(0, 7) !== month ? ' other-month' : ''}${date === today ? ' today' : ''}`}>
            <button type="button" className="day-num" onClick={() => onDay(date)}>{Number(date.slice(8))}</button>
            {items.slice(0, MAX_PER_DAY).map((i) => (
              <ItemChip key={i.key} item={i} tz={tz} onOpen={onOpen} />
            ))}
            {items.length > MAX_PER_DAY && (
              <button type="button" className="link more" onClick={() => onDay(date)}>+{items.length - MAX_PER_DAY} more</button>
            )}
          </div>
        );
      })}
    </div>
  );
}
