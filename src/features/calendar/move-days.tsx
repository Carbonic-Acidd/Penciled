import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { addDays, dateRange, todayIn } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { formatDate, WEEKDAY_NAMES } from '../../lib/format';
import type { CalendarItem } from './build-items';
import { DAYS_SHOWN, firstDayShown } from './move-day';

export function MoveDays({ item, tz, disabled, onPick }: {
  item: CalendarItem;
  tz: string;
  disabled: boolean;
  onPick: (date: string) => void;
}) {
  const today = todayIn(tz);
  const [first, setFirst] = useState(() => firstDayShown(item.date, today));
  const [picked, setPicked] = useState(item.date);
  const group = useRef<HTMLDivElement>(null);
  useEffect(() => group.current?.focus({ preventScroll: true }), []);
  const last = addDays(first, DAYS_SHOWN - 1);
  return (
    <div ref={group} tabIndex={-1} className="move-days" role="group" aria-label="Move to" style={{ '--c': item.color } as CSSProperties}>
      <div className="move-weeks">
        <button type="button" className="icon-button" aria-label="Earlier weeks" onClick={() => setFirst(addDays(first, -DAYS_SHOWN))}><Icon name="left" /></button>
        <span aria-live="polite">{formatDate(first, { month: 'short', day: 'numeric' })} – {formatDate(last, { month: 'short', day: 'numeric' })}</span>
        <button type="button" className="icon-button" aria-label="Later weeks" onClick={() => setFirst(addDays(first, DAYS_SHOWN))}><Icon name="right" /></button>
      </div>
      <div className="move-grid">
        {WEEKDAY_NAMES.map((d) => <span key={d} className="move-weekday" aria-hidden>{d[0]}</span>)}
        {dateRange(first, last).map((date) => (
          <button
            key={date}
            type="button"
            className={`move-day${date === today ? ' today' : ''}${date < today ? ' past' : ''}${date === picked ? ' picked' : ''}`}
            aria-label={`${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${date === today ? ', today' : ''}${date === item.date ? ', its day now' : ''}`}
            disabled={disabled || date === item.date}
            onClick={(e) => {
              if (e.detail > 1) return;
              setPicked(date);
              onPick(date);
            }}
          >
            <span className="day-num">{Number(date.slice(8))}</span>
            {date === picked && <span className="move-mark" />}
          </button>
        ))}
      </div>
    </div>
  );
}
