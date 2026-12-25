import { useCallback, useState, type CSSProperties } from 'react';
import type { Tables } from '../../../shared/database.types';
import { addDays, todayIn, utcToZoned, zonedToUtc } from '../../../shared/time';
import { useCached } from '../../lib/cache';
import { useHiddenItems } from '../../lib/data-events';
import { formatDate, formatTime } from '../../lib/format';
import { isRecent } from '../../lib/recent';
import { navigate } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { DEFAULT_COLOR } from './build-items';
import { finishedLast } from './finished-last';

type Due = Tables<'coursework'> & { classes: { name: string; color: string } | null };
const OVERDUE_DAYS = 14;
const AHEAD_DAYS = 7;

/**
 * What's due: unfinished coursework from the last two weeks (overdue) through the next seven days.
 * Phone home screen above the agenda; laptop sidebar. Tapping a row opens it, where Mark done is; anything marked
 * done anywhere leaves the list, and comes back if it's marked not done (every change calls notifyDataChanged).
 */
export function DueSoon({ variant }: { variant: 'home' | 'side' }) {
  const tz = useProfile()?.timezone;
  const today = tz && todayIn(tz);
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('coursework')
      .select('*, classes(name, color)')
      .eq('is_completed', false)
      .gte('due_at', zonedToUtc(addDays(today!, -OVERDUE_DAYS), '00:00', tz!).toISOString())
      .lt('due_at', zonedToUtc(addDays(today!, AHEAD_DAYS + 1), '00:00', tz!).toISOString())
      .order('due_at');
    if (error) throw error;
    return data as Due[];
  }, [tz, today]);
  // Shared cache, saved on the device for offline. One key whatever the day, so opening offline the next morning
  // still finds the list; it's narrowed to today's window here (and refetched once the app is back online).
  const loaded = useCached(tz ? `due-soon:${tz}` : null, load, { keep: 1 }).data;
  const gone = useHiddenItems();
  const from = tz && zonedToUtc(addDays(today!, -OVERDUE_DAYS), '00:00', tz).toISOString();
  const until = tz && zonedToUtc(addDays(today!, AHEAD_DAYS + 1), '00:00', tz).toISOString();
  const items = loaded && loaded.filter((i) => !gone.has(i.id) && new Date(i.due_at).toISOString() >= from! && new Date(i.due_at).toISOString() < until!);

  const ids = items?.map((i) => i.id);
  const [shown, setShown] = useState(ids);
  const [star, setStar] = useState<'still' | 'drawing' | 'drawn'>('still');
  if (ids && ids.join() !== shown?.join()) {
    setShown(ids);
    setStar(finishedLast(shown, ids, (id) => isRecent('struck', `coursework:${id}`)) ? 'drawing' : 'still');
  }

  if (!tz || !today || !items) return null;
  const now = new Date();
  const when = (due: Date) => {
    const date = utcToZoned(due, tz).date;
    const day = date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : formatDate(date, date < addDays(today, 7) && date > today ? { weekday: 'long' } : { month: 'short', day: 'numeric' });
    return `${day}, ${formatTime(due, tz)}`;
  };
  const overdue = items.filter((i) => new Date(i.due_at) < now).length;

  return (
    <section className={`due due-${variant}`} aria-label="Due soon" data-settle>
      <h2 className="due-title">
        Due soon
        {overdue > 0 && <span className="due-overdue">{overdue} overdue</span>}
      </h2>
      {!items.length && (
        <p className="due-empty">
          <Star drawing={star === 'drawing'} onDrawn={() => setStar('drawn')} />
          {star === 'still' ? 'Nothing due in the next 7 days.' : 'All caught up.'}
        </p>
      )}
      {items.length > 0 && <ul className="due-list">
        {items.map((i) => {
          const due = new Date(i.due_at);
          const late = due < now;
          const day = utcToZoned(due, tz).date;
          return (
            <li key={i.id} data-item-id={i.id} style={{ '--c': i.classes?.color ?? DEFAULT_COLOR } as CSSProperties}>
              <button type="button" className="due-open" onClick={() => openDue(day, i.id)}>
                <span className="due-name">{i.title}</span>
                <span className={`due-when${late ? ' late' : ''}`}>{late ? `Overdue, ${formatDate(day, { month: 'short', day: 'numeric' })}` : when(due)}</span>
              </button>
            </li>
          );
        })}
      </ul>}
    </section>
  );
}

function Star({ drawing, onDrawn }: { drawing: boolean; onDrawn: () => void }) {
  return (
    <svg className={`due-star${drawing ? ' drawing' : ''}`} viewBox="0 0 48 48" aria-hidden>
      <path className="shade" d="M20.4 17.8L30.4 13.4L17 25.6L36.2 18.8L15.4 33L34.4 27L18.6 38.2L36.8 33.6" pathLength={100} onAnimationEnd={onDrawn} />
      <path d="M12.6 43.4C15.6 30.6 18.6 18 22.2 4.6C27 16.4 32.4 28.6 38.8 40.6C27.4 34.6 15.4 27.4 3.4 20.4C16.6 19.6 30 17.4 44.2 14C33.4 23.6 22.6 33.4 10.4 45" pathLength={100} />
    </svg>
  );
}

/** Open the item over the view you are in (month from other pages), moved to its date so you keep your place. */
function openDue(date: string, id: string) {
  const view = location.pathname === '/' ? new URLSearchParams(location.search).get('view') ?? 'month' : 'month';
  navigate(`/?view=${view}&date=${date}&open=coursework:${id}`);
}
