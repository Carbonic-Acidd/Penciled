import { dateRange } from '../../../shared/time';
import { formatDate, formatTime } from '../../lib/format';
import type { CalendarItem } from './build-items';
import { ItemChip } from './item-chip';

/** Week (7 columns, stacked on phones) and day views: each day's items in time order. */
export function ListView(props: {
  from: string;
  to: string;
  today: string;
  byDate: Map<string, CalendarItem[]>;
  tz: string;
  onOpen: (i: CalendarItem) => void;
  onDay?: (date: string) => void;
}) {
  const { from, to, today, byDate, tz, onOpen, onDay } = props;
  const days = dateRange(from, to);
  return (
    <div className={days.length > 1 ? 'week' : 'day'}>
      {days.map((date) => (
        <section key={date} className={`day-col${date === today ? ' today' : ''}`}>
          <h3>
            {onDay ? (
              <button type="button" className="link" onClick={() => onDay(date)}>{formatDate(date)}</button>
            ) : (
              formatDate(date)
            )}
          </h3>
          {(byDate.get(date) ?? []).map((i) => (
            <div key={i.key} className="list-item">
              <ItemChip item={i} tz={tz} onOpen={onOpen} showTime={false} />
              <div className="list-meta">
                {formatTime(i.startsAt, tz)}
                {i.endsAt && ` – ${formatTime(i.endsAt, tz)}`}
                {i.location && ` · ${i.location}`}
              </div>
            </div>
          ))}
          {!byDate.get(date)?.length && <p className="muted">Nothing</p>}
        </section>
      ))}
    </div>
  );
}
