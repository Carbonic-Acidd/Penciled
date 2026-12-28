import { useCallback, useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import type { Tables } from '../../../shared/database.types';
import { addDays, todayIn, utcToZoned, zonedToUtc } from '../../../shared/time';
import { useCached } from '../../lib/cache';
import { useHiddenItems } from '../../lib/data-events';
import { formatDate, formatTime } from '../../lib/format';
import { navigate } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useNow } from '../../lib/use-now';
import { useProfile } from '../../lib/use-profile';
import { useWaitingMarks } from '../../lib/waiting-marks';
import { DEFAULT_COLOR } from './build-items';
import { useDoneMarks } from './done-marks';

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
  const now = useNow();
  const today = tz && todayIn(tz, now);
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('coursework')
      .select('*, classes(name, color)')
      .eq('is_completed', false)
      .gte('due_at', zonedToUtc(addDays(today!, -OVERDUE_DAYS), '00:00', tz!).toISOString())
      .lt('due_at', zonedToUtc(addDays(today!, AHEAD_DAYS + 1), '00:00', tz!).toISOString())
      .order('due_at')
      .order('title')
      .order('id');
    if (error) throw error;
    return data as Due[];
  }, [tz, today]);
  // Shared cache, saved on the device for offline. One key whatever the day, so opening offline the next morning
  // still finds the list; it's narrowed to today's window here (and refetched once the app is back online).
  const { data: loaded, reload } = useCached(tz ? `due-soon:${tz}` : null, load, { keep: 1 });
  const askedOn = useRef(today);
  useEffect(() => {
    if (askedOn.current && askedOn.current !== today) void reload();
    askedOn.current = today;
  }, [today, reload]);
  const gone = useHiddenItems();
  const marks = useDoneMarks();
  const waiting = useWaitingMarks();
  const isDone = (id: string) => (waiting.get(`coursework:${id}`) ?? marks.get(`coursework:${id}`))?.done;
  const from = tz && zonedToUtc(addDays(today!, -OVERDUE_DAYS), '00:00', tz).toISOString();
  const until = tz && zonedToUtc(addDays(today!, AHEAD_DAYS + 1), '00:00', tz).toISOString();
  const items = loaded && loaded.filter((i) => !gone.has(i.id) && !isDone(i.id) && new Date(i.due_at).toISOString() >= from! && new Date(i.due_at).toISOString() < until!);

  const section = useRef<HTMLElement>(null);
  const height = useRef(0);
  useLayoutEffect(() => {
    if (!section.current) return;
    const grew = section.current.offsetHeight - height.current;
    if (variant === 'home' && grew > 0 && height.current && [...marks.values()].some((m) => !m.done)) window.scrollBy({ top: grew, behavior: 'instant' });
    height.current = section.current.offsetHeight;
  });

  if (!tz || !today || !items) return null;
  const when = (due: Date) => {
    const date = utcToZoned(due, tz).date;
    const day = date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : formatDate(date, date < addDays(today, 7) && date > today ? { weekday: 'long' } : { month: 'short', day: 'numeric' });
    return `${day}, ${formatTime(due, tz)}`;
  };
  const overdue = items.filter((i) => new Date(i.due_at) < now).length;

  return (
    <section ref={section} className={`due due-${variant}`} aria-label="Due soon" data-settle>
      <h2 className="due-title">
        Due soon
        {overdue > 0 && <span className="due-overdue">{overdue} overdue</span>}
      </h2>
      {!items.length && <p className="due-empty">Nothing due in the next 7 days.</p>}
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

/** Open the item over the view you are in (month from other pages), moved to its date so you keep your place. */
function openDue(date: string, id: string) {
  const view = location.pathname === '/' ? new URLSearchParams(location.search).get('view') ?? 'month' : 'month';
  navigate(`/?view=${view}&date=${date}&open=coursework:${id}`);
}
