import { formatDate } from '../../lib/format';
import type { DateSpan } from './saved-ahead';

const long = (date: string) => formatDate(date, { month: 'long', day: 'numeric', year: 'numeric' });

export function NotSaved({ from, saved }: { from: string; saved: DateSpan | null }) {
  return (
    <section className="not-saved" role="status">
      <strong>{saved && from < saved.from ? 'You’re offline, and this is too far back.' : 'You’re offline, and this isn’t saved yet.'}</strong>
      <p>{saved ? `This device has ${long(saved.from)} through ${long(saved.to)}.` : 'Open the calendar online once to keep it on this device.'}</p>
      <p>It fills in when you’re back online.</p>
    </section>
  );
}
