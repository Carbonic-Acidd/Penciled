import { useEffect, useState, type CSSProperties } from 'react';
import { addDays, todayIn, utcToZoned, zonedToUtc } from '../../../shared/time';
import { formatDate, formatTime, hhmm } from '../../lib/format';
import { useProfile } from '../../lib/use-profile';
import { clashesWith, clashLine, dayWindow, isPickableDate, plannedTime, takingTime, type Plan, type Span } from './clashes';
import { shortTitle } from './item-chip';
import { visibleRange } from './range';
import { useCalendarData } from './use-calendar-data';

const SAY_AFTER_MS = 700;
const ANY_DAY = '2000-01-01';
const LONG_DAY_MS = 16 * 3_600_000;

export function DayRuler({ date, plan }: { date: string; plan: Plan | null }) {
  const tz = useProfile()?.timezone ?? 'America/New_York';
  const today = todayIn(tz);
  const pickable = isPickableDate(date);
  const time = pickable && plan ? plannedTime(plan, tz, today) : null;
  const day = time?.date ?? (pickable ? date : ANY_DAY);
  const month = visibleRange('month', day);
  const lastDay = time ? utcToZoned(time.endsAt, tz).date : day;
  const { current, error } = useCalendarData(month.from, lastDay > month.to ? lastDay : month.to, pickable ? tz : undefined, { keep: 0 });

  const items = current && !error ? takingTime({ data: current, from: day, to: lastDay, tz, except: plan?.id ?? '' }) : [];
  const [midnight, nextMidnight] = [day, addDays(day, 1)].map((d) => zonedToUtc(d, '00:00', tz));
  const shown = items.filter((i) => i.startsAt < nextMidnight && i.endsAt > midnight);
  const waiting = date !== '' && !error && !current;
  const [open, setOpen] = useState(false);
  const clashes = time ? clashesWith(time, items) : [];
  const opens = waiting ? open : shown.length + clashes.length > 0;
  if (opens !== open) setOpen(opens);

  const weekly = plan?.repeat === 'weekly' && (date < today ? 'Next' : 'First');
  const line = time && opens && !waiting ? clashLine({ time, clashes, weekly, tz }) : '';
  const [said, setSaid] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSaid(line), SAY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [line]);

  const window = dayWindow(day, time ? [...shown, time] : shown, tz);
  const length = +window.endsAt - +window.startsAt;
  const across = (at: Date) => Math.min(Math.max((+at - +window.startsAt) / length, 0), 1);
  const place = (s: Span) => ({ '--from': across(s.startsAt), '--to': across(s.endsAt) }) as CSSProperties;
  const step = length > LONG_DAY_MS ? 4 : 2;
  const hours = Array.from({ length: 24 / step }, (_, n) => zonedToUtc(day, hhmm(n * step * 60), tz)).filter((h) => h >= window.startsAt && h < window.endsAt);

  return (
    <div className={`day-ruler${open ? '' : ' closed'}`}>
      <div className="day-ruler-body">
        <div role="img" aria-label={`${formatDate(day)}: ${shown.map((i) => `${shortTitle(i)}, ${formatTime(i.startsAt, tz)} to ${formatTime(i.endsAt, tz)}`).join('; ')}`}>
          <div className="day-ruler-track">
            {hours.map((h) => <span key={+h} className="day-ruler-tick" style={place({ startsAt: h, endsAt: h })} />)}
            {shown.map((i, n) => (
              <span key={i.key} className="day-ruler-block" style={{ ...place(i), '--c': i.color, '--lane': clashesWith(i, shown.slice(0, n)).length } as CSSProperties}>{shortTitle(i)}</span>
            ))}
            {time && !waiting && <span className={`day-ruler-pencil${clashes.length ? ' clash' : ''}`} style={place(time)} />}
          </div>
          <div className="day-ruler-hours">{hours.map((h) => <span key={+h} style={place({ startsAt: h, endsAt: h })}>{formatTime(h, tz)}</span>)}</div>
        </div>
        <p className="day-ruler-line" aria-hidden>{line}</p>
      </div>
      <p className="sr-only" role="status">{said}</p>
    </div>
  );
}
