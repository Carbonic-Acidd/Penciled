import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import type { Tables } from '../../../shared/database.types';
import { addDays, todayIn, utcToZoned, zonedToUtc } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { announce } from '../../components/toast';
import { useCached } from '../../lib/cache';
import { useHiddenItems } from '../../lib/data-events';
import { formatDate, formatTime } from '../../lib/format';
import { isRecent, markRecent } from '../../lib/recent';
import { navigate } from '../../lib/router';
import { saveDone } from '../../lib/save-done';
import { settle } from '../../lib/settle';
import { supabase } from '../../lib/supabase';
import { useNow } from '../../lib/use-now';
import { useProfile } from '../../lib/use-profile';
import { useWaitingMarks } from '../../lib/waiting-marks';
import { DEFAULT_COLOR } from './build-items';
import { markDone, useDoneMarks } from './done-marks';
import { sayMarkFailed } from './mark-messages';
import { SwipeRow } from './swipe-row';

type Due = Tables<'coursework'> & { classes: { name: string; color: string } | null };
const OVERDUE_DAYS = 14;
const AHEAD_DAYS = 7;
const UNDO_MS = 5000;
const isHeld = (list: HTMLElement) => !!document.querySelector('.modal-backdrop') || list.matches(':has(:focus-visible)') || (matchMedia('(hover: hover)').matches && list.matches(':hover'));
const without = (ids: ReadonlySet<string>, gone: string[]) => new Set([...ids].filter((id) => !gone.includes(id)));

/**
 * What's due: unfinished coursework from the last two weeks (overdue) through the next seven days.
 * Phone home screen above the agenda; laptop sidebar. Tapping a row opens it. A row checked off here stays, crossed out,
 * with Undo for UNDO_MS; anything marked done elsewhere leaves at once, and comes back if it's marked not done.
 */
export function DueSoon({ variant }: { variant: 'home' | 'side' }) {
  const tz = useProfile()?.timezone;
  const now = useNow();
  const today = tz && todayIn(tz, now);
  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('coursework')
      .select('*, classes(name, color)')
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
  const [undoable, setUndoable] = useState<ReadonlySet<string>>(new Set());
  const attempts = useRef(new Map<string, number>());
  const isDone = (w: Due) => (waiting.get(`coursework:${w.id}`) ?? marks.get(`coursework:${w.id}`))?.done ?? w.is_completed;
  const broughtBack = (loaded ?? []).filter((w) => undoable.has(w.id) && !isDone(w)).map((w) => w.id);
  if (broughtBack.length) setUndoable(without(undoable, broughtBack));
  const from = tz && zonedToUtc(addDays(today!, -OVERDUE_DAYS), '00:00', tz).toISOString();
  const until = tz && zonedToUtc(addDays(today!, AHEAD_DAYS + 1), '00:00', tz).toISOString();
  const items = loaded && loaded.filter((i) => !gone.has(i.id) && (!isDone(i) || undoable.has(i.id)) && new Date(i.due_at).toISOString() >= from! && new Date(i.due_at).toISOString() < until!);

  if (!tz || !today || !items) return null;
  const when = (due: Date) => {
    const date = utcToZoned(due, tz).date;
    const day = date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : formatDate(date, date < addDays(today, 7) && date > today ? { weekday: 'long' } : { month: 'short', day: 'numeric' });
    return `${day}, ${formatTime(due, tz)}`;
  };
  const overdue = items.filter((i) => new Date(i.due_at) < now && !isDone(i)).length;

  async function check(w: Due, done: boolean) {
    const key = `coursework:${w.id}`;
    const attempt = (attempts.current.get(w.id) ?? 0) + 1;
    attempts.current.set(w.id, attempt);
    if (done) setUndoable((ids) => new Set([...ids, w.id]));
    announce(`${done ? 'Marked done' : 'Marked not done'}: ${w.title}`);
    try {
      await markDone(key, done, saveDone({ key, title: w.title, target: { kind: 'coursework', courseworkId: w.id }, done }));
    } catch (e) {
      if (attempts.current.get(w.id) === attempt) sayMarkFailed(w.title, done, e);
    }
  }
  const letGo = (id: string, button: HTMLElement) => {
    const agenda = button.getBoundingClientRect().bottom < 0 ? document.querySelector<HTMLElement>('.agenda') : null;
    button.style.visibility = 'hidden';
    settle(() => flushSync(() => setUndoable((ids) => without(ids, [id]))), agenda);
  };

  return (
    <section className={`due due-${variant}`} aria-label="Due soon" data-settle>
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
          const done = isDone(i);
          const key = `coursework:${i.id}`;
          const nameId = `due-${i.id}`;
          return (
            <SwipeRow key={i.id} as="li" className={`due-row${done && isRecent('struck', key) ? ' striking' : ''}`} style={{ '--c': i.classes?.color ?? DEFAULT_COLOR } as CSSProperties} itemId={i.id} itemKey={key} done={done} onSwipe={(to) => void check(i, to)}>
              <button type="button" className="due-open" onClick={() => openDue(day, i.id)}>
                <span id={nameId} className="due-name"><span className="ink">{i.title}</span>{done && <span className="sr-only">, done</span>}</span>
                <span className={`due-when${late && !done ? ' late' : ''}`}>{late ? `Overdue, ${formatDate(day, { month: 'short', day: 'numeric' })}` : when(due)}</span>
              </button>
              <CheckButton done={done} describedBy={nameId} onPress={() => {
                if (!done) markRecent('struck', key);
                void check(i, !done);
              }} onOver={(button) => letGo(i.id, button)} />
            </SwipeRow>
          );
        })}
      </ul>}
    </section>
  );
}

function CheckButton({ done, describedBy, onPress, onOver }: {
  done: boolean;
  describedBy: string;
  onPress: () => void;
  onOver: (button: HTMLElement) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const over = useRef(onOver);
  useEffect(() => void (over.current = onOver), [onOver]);
  useEffect(() => {
    const el = button.current;
    const list = el?.closest('ul');
    if (!done || !el || !list) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let touching = false;
    let wasHeld: boolean | null = null;
    const count = () => {
      const held = touching || isHeld(list);
      if (held === wasHeld) return;
      wasHeld = held;
      clearTimeout(timer);
      el.toggleAttribute('data-held', held);
      if (!held) timer = setTimeout(() => over.current(el), UNDO_MS);
    };
    const onTouch = (e: TouchEvent) => {
      touching = e.type === 'touchstart' || (touching && e.targetTouches.length > 0);
      count();
    };
    const onFocusOut = () => setTimeout(count);
    const sheets = new MutationObserver(onFocusOut);
    const stop = new AbortController();
    const { signal } = stop;
    count();
    sheets.observe(document.body, { childList: true });
    list.addEventListener('pointerenter', count, { signal });
    list.addEventListener('pointerleave', count, { signal });
    list.addEventListener('focusin', count, { signal });
    list.addEventListener('focusout', onFocusOut, { signal });
    for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) list.addEventListener(type, onTouch, { signal, passive: true });
    return () => {
      clearTimeout(timer);
      sheets.disconnect();
      stop.abort();
    };
  }, [done]);
  return (
    <button ref={button} type="button" className={done ? 'due-undo' : 'due-check'} style={{ '--undo-ms': `${UNDO_MS}ms` } as CSSProperties} aria-label={done ? 'Undo' : 'Mark done'} aria-describedby={describedBy} onClick={(e) => e.detail < 2 && onPress()}>
      {done ? 'Undo' : <Icon name="check" size={20} />}
    </button>
  );
}

/** Open the item over the view you are in (month from other pages), moved to its date so you keep your place. */
function openDue(date: string, id: string) {
  const view = location.pathname === '/' ? new URLSearchParams(location.search).get('view') ?? 'month' : 'month';
  navigate(`/?view=${view}&date=${date}&open=coursework:${id}`);
}
