import type { QuickAddItem } from '../../../shared/quick-add';
import { addDays, todayIn, utcToZoned } from '../../../shared/time';
import { formatDate, formatTime } from '../../lib/format';
import { useProfile } from '../../lib/use-profile';

function slotLabel(iso: string, tz: string): string {
  const [at, today] = [new Date(iso), todayIn(tz)];
  const { date } = utcToZoned(at, tz);
  const isNear = date > today && date < addDays(today, 7);
  const day = date === today ? 'Today' : formatDate(date, isNear ? { weekday: 'short' } : { month: 'short', day: 'numeric' });
  return `${day} ${formatTime(at, tz)}`;
}

export function MovedNote({ summary, moved }: { summary: string; moved: NonNullable<QuickAddItem['moved']> }) {
  const tz = useProfile()?.timezone;
  if (!tz) return summary;
  return (
    <span className="moved-note">
      <span className="sr-only">{summary}</span>
      <span className="moved-title" aria-hidden>Moved {moved.name}</span>
      <span className="moved-slips" aria-hidden>
        <span className="moved-slip was">
          {slotLabel(moved.from, tz)}
          <svg className="moved-strike" viewBox="0 0 100 10" preserveAspectRatio="none"><path pathLength="1" d="M1 5.9C22 4.6 40 5.9 58 5.2S86 4.7 99 5.3" /></svg>
        </span>
        <span className="moved-to">
          <svg className="moved-arrow" width="22" height="14" viewBox="0 0 22 14"><path pathLength="1" d="M1.5 8.5C6 5.5 12 5.8 19.5 7.2" /><path pathLength="1" d="M14.5 2.5c1.4 2 3 3.5 5 4.7-2.2.9-3.9 2.2-5.4 4.3" /></svg>
          <span className="moved-slip">{slotLabel(moved.to, tz)}</span>
        </span>
      </span>
    </span>
  );
}
