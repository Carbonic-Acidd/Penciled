import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { addDays, dateRange, todayIn } from '../../shared/time';
import { Icon } from './icon';
import { formatDate, WEEKDAY_NAMES } from '../lib/format';
import { DAYS_SHOWN, firstDayShown } from '../lib/move-work';

export function MoveDays({ on, color, tz, disabled, onPick }: {
  on: string;
  color: string;
  tz: string;
  disabled: boolean;
  onPick: (date: string) => void;
}) {
  const today = todayIn(tz);
  const [first, setFirst] = useState(() => firstDayShown(on, today));
  const [picked, setPicked] = useState(on);
  const group = useRef<HTMLDivElement>(null);
  useEffect(() => group.current?.focus({ preventScroll: true }), []);
  const last = addDays(first, DAYS_SHOWN - 1);
  return (
    <div ref={group} tabIndex={-1} className="move-days" role="group" aria-label="Move to" style={{ '--c': color } as CSSProperties}>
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
            aria-label={`${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${date === today ? ', today' : ''}${date === on ? ', its day now' : ''}`}
            disabled={disabled || date === on}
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
