import { formatInstant, pad, wholeDays, type DaySpan } from '../../shared/time';

// Display formatting in the user's timezone. Times read '11:45am' / '2pm' everywhere, like formatWallTime.

const compact = (t: string) => t.replace(':00', '').replace(/\s?([AP]M)/, (_, x: string) => x.toLowerCase());

export function formatTime(instant: Date, tz: string): string {
  return compact(formatInstant(instant, { timeZone: tz, hour: 'numeric', minute: '2-digit' }));
}

export function formatDate(date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }): string {
  return formatInstant(new Date(`${date}T12:00:00Z`), { timeZone: 'UTC', ...opts });
}

export function formatDateTime(instant: Date, tz: string): string {
  return compact(formatInstant(instant, { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
}

export const formatDays = ({ from, to }: DaySpan) => (from === to ? formatDate(from) : `${formatDate(from)} – ${formatDate(to)}`);

export function formatStretch(start: Date, end: Date, tz: string): string {
  const days = wholeDays(start, end, tz);
  return days ? `${formatDays(days)}, all day` : `${formatDateTime(start, tz)} – ${formatDateTime(end, tz)}`;
}

export function formatDuration(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440} day${minutes === 1440 ? '' : 's'}`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ');
}

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** 'HH:MM[:SS]' wall time → '2:30pm'. */
export function formatWallTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const hour = h % 12 || 12;
  return m ? `${hour}:${pad(m)}${suffix}` : `${hour}${suffix}`;
}

export const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

/** Moving the start keeps the event's length (8–9:30pm moved to 7pm becomes 7–8:30pm), capped at 23:59. */
export function keepLength(oldStart: string, oldEnd: string, newStart: string): string {
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const length = mins(oldEnd) - mins(oldStart);
  if (!oldStart || !newStart || length <= 0) return oldEnd;
  const end = Math.min(mins(newStart) + length, 23 * 60 + 59);
  return hhmm(end);
}

/** "just now", "5 min ago", "3 hr ago", else a short date ("Dec 14"): short enough to sit beside a button. */
export function timeAgo(iso: string, now = Date.now()): string {
  const minutes = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} hr ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
