import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import type { Tables } from '../../../shared/database.types';
import { addDays, todayIn, utcToZoned, zonedToUtc } from '../../../shared/time';
import { CheckRing } from '../../components/check-ring';
import { Toast } from '../../components/toast';
import { notifyDataChanged, useDataChanged } from '../../lib/data-events';
import { formatDate, formatTime } from '../../lib/format';
import { navigate } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { setCourseworkCompleted } from './actions';
import { DEFAULT_COLOR } from './build-items';

type Due = Tables<'coursework'> & { classes: { name: string; color: string } | null };
const OVERDUE_DAYS = 14;
const AHEAD_DAYS = 7;

/**
 * What's due: unfinished coursework from the last two weeks (overdue) through the next seven days.
 * Phone home screen above the agenda; laptop sidebar. Hidden when there's nothing due.
 */
export function DueSoon({ variant }: { variant: 'home' | 'side' }) {
  const tz = useProfile()?.timezone;
  const [items, setItems] = useState<Due[] | null>(null);
  const [undo, setUndo] = useState<Due | null>(null);

  const load = useCallback(async () => {
    if (!tz) return;
    const today = todayIn(tz);
    const { data } = await supabase
      .from('coursework')
      .select('*, classes(name, color)')
      .eq('is_completed', false)
      .gte('due_at', zonedToUtc(addDays(today, -OVERDUE_DAYS), '00:00', tz).toISOString())
      .lt('due_at', zonedToUtc(addDays(today, AHEAD_DAYS + 1), '00:00', tz).toISOString())
      .order('due_at');
    setItems((data ?? []) as Due[]);
  }, [tz]);
  useEffect(() => void load(), [load]);
  useDataChanged(load);
  const closeUndo = useCallback(() => setUndo(null), []);

  const [ticked, setTicked] = useState<string | null>(null);
  const [failed, setFailed] = useState('');
  const closeFailed = useCallback(() => setFailed(''), []);

  async function toggle(item: Due, done: boolean) {
    // Let the tick draw before the row leaves the list.
    setTicked(done ? item.id : null);
    try {
      await Promise.all([setCourseworkCompleted(item.id, done), done && new Promise((r) => setTimeout(r, 240))]);
    } catch {
      setTicked(null);
      return setFailed(`Couldn’t mark ${item.title} ${done ? 'done' : 'not done'}. Check your connection and try again.`);
    }
    setUndo(done ? item : null);
    notifyDataChanged();
  }

  if (!tz || !items) return null;
  const today = todayIn(tz);
  const now = new Date();
  const when = (due: Date) => {
    const date = utcToZoned(due, tz).date;
    const day = date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : formatDate(date, date < addDays(today, 7) && date > today ? { weekday: 'long' } : { month: 'short', day: 'numeric' });
    return `${day}, ${formatTime(due, tz)}`;
  };
  const overdue = items.filter((i) => new Date(i.due_at) < now).length;

  return (
    <section className={`due due-${variant}`} aria-label="Due soon">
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
            <li key={i.id} style={{ '--c': i.classes?.color ?? DEFAULT_COLOR } as CSSProperties}>
              <button type="button" className="ring-btn" aria-label={`Mark ${i.title} done`} aria-pressed={ticked === i.id} onClick={() => toggle(i, true)}><CheckRing done={ticked === i.id} /></button>
              <button type="button" className="due-open" onClick={() => openDue(day, i.id)}>
                <span className="due-name">{i.title}</span>
                <span className={`due-when${late ? ' late' : ''}`}>{late ? `Overdue, ${formatDate(day, { month: 'short', day: 'numeric' })}` : when(due)}</span>
              </button>
            </li>
          );
        })}
      </ul>}
      {failed && <Toast onClose={closeFailed}><span>{failed}</span></Toast>}
      {undo && <UndoToast item={undo} onUndo={() => toggle(undo, false)} onClose={closeUndo} />}
    </section>
  );
}

/** Open the item over the view you are in (month from other pages), moved to its date so you keep your place. */
function openDue(date: string, id: string) {
  const view = location.pathname === '/' ? new URLSearchParams(location.search).get('view') ?? 'month' : 'month';
  navigate(`/?view=${view}&date=${date}&open=coursework:${id}`);
}

function UndoToast({ item, onUndo, onClose }: { item: Due; onUndo: () => void; onClose: () => void }) {
  return (
    <Toast onClose={onClose} ms={6000}>
      <span>Marked done: {item.title}</span>
      <button type="button" className="toast-action" onClick={() => (onUndo(), onClose())}>Undo</button>
    </Toast>
  );
}
