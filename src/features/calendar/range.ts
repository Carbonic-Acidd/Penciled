import { addDays, isRealDate, weekdayOf } from '../../../shared/time';
import { formatDate } from '../../lib/format';
import { isPickableDate } from './clashes';

export type View = 'month' | 'week' | 'day';

export const dayAsked = (date: string | null, today: string) => (date && isPickableDate(date) && isRealDate(date) ? date : today);

/** Visible local-date range for a view around `anchor` (weeks start Sunday). */
export function visibleRange(view: View, anchor: string): { from: string; to: string } {
  if (view === 'day') return { from: anchor, to: anchor };
  if (view === 'week') {
    const from = addDays(anchor, -weekdayOf(anchor));
    return { from, to: addDays(from, 6) };
  }
  const first = `${anchor.slice(0, 7)}-01`;
  const last = addDays(shiftMonth(first, 1), -1);
  return { from: addDays(first, -weekdayOf(first)), to: addDays(last, 6 - weekdayOf(last)) };
}

function shiftMonth(date: string, months: number): string {
  const d = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function step(view: View, anchor: string, dir: 1 | -1, today: string): string {
  if (view === 'month') {
    const first = shiftMonth(anchor, dir);
    return first.slice(0, 7) === today.slice(0, 7) ? today : first;
  }
  return addDays(anchor, view === 'week' ? 7 * dir : dir);
}

export function rangeTitle(view: View, anchor: string): string {
  if (view === 'month') return formatDate(`${anchor.slice(0, 7)}-01`, { month: 'long', year: 'numeric' });
  if (view === 'day') return formatDate(anchor, { weekday: 'short', month: 'short', day: 'numeric' });
  // Short enough for one line on a phone: "Dec 13 – 19", or "Nov 29 – Dec 5" across months.
  const { from, to } = visibleRange('week', anchor);
  const end = from.slice(0, 7) === to.slice(0, 7) ? String(Number(to.slice(8))) : formatDate(to, { month: 'short', day: 'numeric' });
  return `${formatDate(from, { month: 'short', day: 'numeric' })} – ${end}`;
}
