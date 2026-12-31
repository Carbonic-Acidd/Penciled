import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { addDays, dateRange, todayIn, zonedToUtc } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Menu } from '../../components/menu';
import { Squiggle } from '../../components/squiggle';
import { Toast } from '../../components/toast';
import { settled, useCached } from '../../lib/cache';
import { notifyDataChanged, useHiddenItems } from '../../lib/data-events';
import { formatDate, formatTime } from '../../lib/format';
import { itemElements, wash } from '../../lib/land';
import { isOnline, OFFLINE_EDIT } from '../../lib/online';
import { markRecent } from '../../lib/recent';
import { Link, navigate, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useMediaQuery, WIDE } from '../../lib/use-media-query';
import { updateProfile, useProfile } from '../../lib/use-profile';
import { MarkRefused, saveDone } from '../../lib/save-done';
import { useSwipe } from '../../lib/use-swipe';
import { dismissRefused, saveInOrder, useRefusedMarks, useWaitingMarks } from '../../lib/waiting-marks';
import { doneChange, moveItem, resizeItem } from './actions';
import { buildItems, editPath, groupByDate, ITEM_TYPES, type CalendarItem, type Length } from './build-items';
import { doneMarks, markDone, remark, useDoneMarks } from './done-marks';
import { DueSoon } from './due-soon';
import { EmptyDay } from './empty-day';
import { HourGrid } from './hour-grid';
import { ItemMenu, menuSpot, type MenuSpot } from './item-menu';
import { ItemPopup } from './item-popup';
import { Agenda } from './list-view';
import { dayAndTime, movedTo, type Place, type Placement } from './move-day';
import { MonthView } from './month-view';
import { NOT_SAVED_YET, NotSaved } from './not-saved';
import { PullMark, usePullToRefresh } from './pull-to-refresh';
import { rangeTitle, step, visibleRange, type View } from './range';
import { savedAhead } from './saved-ahead';
import { TodayLeaf } from './today-leaf';
import { useTurn } from './turn';
import { useCalendarData } from './use-calendar-data';
import { Walk } from './walk-keys';

const TYPE_LABELS: Record<string, string> = { class: 'Classes', assignment: 'Assignments', quiz: 'Quizzes', exam: 'Exams', project: 'Projects', event: 'Events' };
/** Days of agenda under the phone month grid, starting at the selected day. */
const AGENDA_DAYS = 7;

const refusedText = (marks: readonly { title: string; done: boolean }[]) => (marks.length === 1
  ? `Couldn’t mark ${marks[0].title} ${marks[0].done ? 'done' : 'not done'}, so it’s back as it was.`
  : `Couldn’t save ${marks.length} items you checked off, so they’re back as they were.`);

/** Classes in any semester: none at all means first run, and the calendar points to the Classes page. */
async function countClasses(): Promise<number> {
  const { count, error } = await supabase.from('classes').select('id', { count: 'exact', head: true });
  if (error) throw error;
  return count ?? 0;
}

export function CalendarPage({ tools }: { tools?: ReactNode }) {
  const profile = useProfile();
  const tz = profile?.timezone ?? 'America/New_York';
  const params = useSearchParams();
  const wide = useMediaQuery(WIDE);
  const hourGrid = useMediaQuery('(min-width: 1000px)');
  const today = todayIn(tz);
  const [, recheckToday] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const recheck = () => todayIn(tz) !== today && recheckToday();
    const midnight = setTimeout(recheck, zonedToUtc(addDays(today, 1), '00:00', tz).getTime() - Date.now() + 1000);
    const onShow = () => document.visibilityState === 'visible' && recheck();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearTimeout(midnight);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [today, tz]);
  const view = (['month', 'week', 'day'].includes(params.get('view') ?? '') ? params.get('view') : 'month') as View;
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '') ? params.get('date')! : today;
  const { from, to } = visibleRange(view, anchor);
  const { data, isThisRange, error, notSaved, place, showLength } = useCalendarData(from, to, profile?.timezone);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuSpot | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: () => Promise<void> } | null>(null);
  // Done / not done shows on the item itself; screen readers hear it here instead of in a toast.
  const [said, setSaid] = useState('');
  const openParam = params.get('open');
  // Notification and toast links open an item with ?open=<item key>.
  useEffect(() => setSelectedKey(openParam), [openParam]);
  const hidden = useMemo(() => profile?.hidden_types ?? [], [profile?.hidden_types]);
  // First run: no classes at all (any semester), so the calendar points to the Classes page.
  const classCount = useCached('class-count', countClasses, { keep: 1 }).data ?? null;

  // First load: the empty grid is sketched in (.sketching), then the items ink in once (.inking). Data already in the
  // cache (coming back to the calendar) is just there.
  const [loaded, setLoaded] = useState(!!data);
  const [inking, setInking] = useState(false);
  if (data && !loaded) {
    setLoaded(true);
    setInking(true);
  }
  useEffect(() => {
    if (!inking) return;
    const timer = setTimeout(() => setInking(false), 600);
    return () => clearTimeout(timer);
  }, [inking]);

  // Turning the calendar: the new grid and title come in from the way you went (turn.ts). Not on the first draw.
  const { pageRef, titleRef } = useTurn(view, anchor, !!profile);

  // An erased quick add leaves at once, before its delete is back from the server.
  const gone = useHiddenItems();
  const marks = useDoneMarks();
  const waiting = useWaitingMarks();
  const everything = useMemo(
    () => (data ? buildItems(data, from, to, tz) : [])
      .filter((i) => !gone.has(i.itemId))
      .map((i) => ({ ...i, isCompleted: waiting.get(i.key)?.done ?? marks.get(i.key)?.done ?? i.isCompleted })),
    [data, from, to, tz, gone, marks, waiting],
  );
  const items = useMemo(() => everything.filter((i) => !hidden.includes(i.type)), [everything, hidden]);
  const byDate = useMemo(() => groupByDate(items, from, to, tz), [items, from, to, tz]);
  const selected = everything.find((i) => i.key === selectedKey);

  const go = (v: View, d: string, replace = false) => navigate(`/?view=${v}&date=${d}`, replace);
  const swipe = useSwipe((by) => go(view, step(view, anchor, by, today)));
  const showTypes = (hidden_types: string[]) => void updateProfile({ hidden_types }).catch((e: Error) => setToast({ text: isOnline() ? `Couldn’t save that. ${e.message}` : OFFLINE_EDIT }));
  const toggle = (type: string) => showTypes(hidden.includes(type) ? hidden.filter((t) => t !== type) : [...hidden, type]);
  const open = (i: CalendarItem) => setSelectedKey(i.key);
  const closeItem = () => {
    setSelectedKey(null);
    const query = new URLSearchParams(location.search);
    if (!query.has('open')) return;
    query.delete('open');
    navigate(`/?${query}`, true);
  };
  const inMenu = menu && everything.find((i) => i.key === menu.key);
  if (menu && !inMenu) setMenu(null);
  const openMenu = (e: MouseEvent) => {
    const spot = menuSpot(e);
    if (!spot) return;
    e.preventDefault();
    setMenu(spot);
  };
  const closeMenu = useCallback(() => setMenu(null), []);
  const closeToast = useCallback(() => setToast(null), []);

  // Phone week list: bring today into view once per week shown, not on every reload.
  const scrolledWeek = useRef('');
  useEffect(() => {
    if (view !== 'week' || hourGrid || !data || scrolledWeek.current === from) return;
    scrolledWeek.current = from;
    document.querySelector('.agenda-day.is-today')?.scrollIntoView({ block: 'center' });
  }, [view, hourGrid, data, from]);

  // Laptop shortcuts: ←/→ change period, T today, M/W/D switch view.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      // defaultPrevented: the phone month grid already used the arrow to move the day.
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, select, [contenteditable]') || document.querySelector('[aria-modal=true]')) return;
      const k = e.key.toLowerCase();
      const to = k === 'arrowleft' ? [view, step(view, anchor, -1, today)] : k === 'arrowright' ? [view, step(view, anchor, 1, today)]
        : k === 't' ? [view, today] : k === 'm' ? ['month', anchor] : k === 'w' ? ['week', anchor] : k === 'd' ? ['day', anchor] : null;
      if (!to) return;
      e.preventDefault();
      navigate(`/?view=${to[0]}&date=${to[1]}`, k === 'm' || k === 'w' || k === 'd');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, anchor, today]);

  usePullToRefresh(pageRef, !!profile && !wide, async () => {
    notifyDataChanged();
    if (isOnline()) await settled();
  });

  const markFailed = (item: CalendarItem, done: boolean, error: unknown) => setToast({ text: error instanceof MarkRefused ? refusedText([{ title: item.title, done }]) : `Couldn’t mark ${item.title} ${done ? 'done' : 'not done'}. Check your connection and try again.` });
  const refused = useRefusedMarks();
  useEffect(() => {
    if (!refused.length) return;
    setToast({ text: refusedText(refused) });
    dismissRefused();
  }, [refused]);
  const sayMarked = (item: CalendarItem, done: boolean) => setSaid(`${done ? 'Marked done' : 'Marked not done'}: ${item.title}`);
  async function complete(item: CalendarItem, done: boolean) {
    const mark = doneMarks().get(item.key);
    if (done) markRecent('struck', item.key);
    try {
      await saveInOrder(item.key, saveDone(doneChange(item, done)));
    } catch (e) {
      return markFailed(item, done, e);
    }
    // The pencil strikes it through when it redraws as done.
    if (done) markRecent('struck', item.key);
    // Every list (this calendar, Due soon, class pages) reloads, so a done item leaves Due soon and comes back when undone.
    notifyDataChanged();
    remark(item.key, mark, done);
    sayMarked(item, done);
  }
  async function swipeDone(item: CalendarItem, done: boolean) {
    try {
      await markDone(item.key, done, saveDone(doneChange(item, done)));
      sayMarked(item, done);
    } catch (e) {
      markFailed(item, done, e);
    }
  }
  function checkOff(item: CalendarItem) {
    if (!item.isCompleted) markRecent('struck', item.key);
    void swipeDone(item, !item.isCompleted);
  }
  const save = (item: CalendarItem, to: Placement) => saveInOrder(item.itemId, () => moveItem(item, to, to.edited));
  async function put(item: CalendarItem, to: Placement, from: Placement) {
    place(item, to);
    try {
      await save(item, to);
    } catch (e) {
      place(item, from);
      throw e;
    }
  }
  async function move(item: CalendarItem, target: Place, dropped = false) {
    if (!isOnline()) return setToast({ text: OFFLINE_EDIT });
    const row = item.event ?? item.coursework;
    const to = { ...target, edited: true };
    const from = {
      start: item.coursework ? new Date(item.coursework.due_at) : item.startsAt,
      minutes: target.minutes === undefined ? undefined : row?.duration_minutes,
      edited: !!row?.is_edited,
    };
    try {
      await (dropped ? put(item, to, from) : save(item, to));
    } catch {
      notifyDataChanged();
      return setToast({ text: `Couldn’t move ${item.title}. Check your connection and try again.` });
    }
    notifyDataChanged();
    setToast({ text: `Moved to ${dayAndTime(to.start, today, tz)}`, undo: () => put(item, from, to) });
    void settled().then(() => itemElements(item.itemId).slice(0, 1).forEach(wash));
  }
  async function saveLength(item: CalendarItem, to: Length, from: Length) {
    showLength(item, to);
    try {
      await saveInOrder(item.itemId, () => resizeItem(item, to.minutes, to.edited));
    } catch (e) {
      showLength(item, from);
      throw e;
    }
  }
  async function resize(item: CalendarItem, endsAt: Date) {
    if (!isOnline()) return setToast({ text: OFFLINE_EDIT });
    const row = item.event ?? item.coursework;
    const to = { minutes: Math.round((endsAt.getTime() - item.startsAt.getTime()) / 60_000), edited: true };
    const from = { minutes: row?.duration_minutes ?? null, edited: !!row?.is_edited };
    try {
      await saveLength(item, to, from);
    } catch {
      notifyDataChanged();
      return setToast({ text: `Couldn’t change when ${item.title} ends. Check your connection and try again.` });
    }
    notifyDataChanged();
    setToast({ text: `Now ends at ${formatTime(endsAt, tz)}`, undo: () => saveLength(item, from, to) });
  }
  function pencilIn(date: string, start: string, end: string) {
    if (!isOnline()) return setToast({ text: OFFLINE_EDIT });
    navigate(`/events/new?date=${date}&start=${start}&end=${end}&view=${view}`);
  }
  const emptyDay = (date: string) => {
    const onDay = groupByDate(everything, from, to, tz).get(date) ?? [];
    const hiddenHere = hidden.filter((t) => onDay.some((i) => i.type === t)).map((t) => TYPE_LABELS[t].toLowerCase());
    return <EmptyDay date={date} tz={tz} hidden={hiddenHere} onAdd={pencilIn} />;
  };
  async function undoToast() {
    if (!toast?.undo) return;
    setToast(null);
    try {
      await toast.undo();
    } catch {
      setToast({ text: `Couldn’t undo. Check your connection and try again.` });
    }
    notifyDataChanged();
  }

  if (!profile) return <Squiggle />;
  const showsToday = today >= from && today <= to && (view !== 'month' || today.slice(0, 7) === anchor.slice(0, 7));
  const monthName = formatDate(`${anchor.slice(0, 7)}-01`, { month: 'long' });
  const title = view === 'month'
    ? <>{monthName} <span className="year">{anchor.slice(0, 4)}</span></>
    : rangeTitle(view, anchor);
  const agendaDays = Array.from({ length: AGENDA_DAYS }, (_, i) => addDays(anchor, i)).filter((d) => d <= to);
  const start = classCount === 0 && (
    <section className="card cal-start" aria-labelledby="cal-start-title">
      <h2 id="cal-start-title">Start with your classes</h2>
      <p>Add your semester and its classes once, and every meeting fills in here.</p>
      <Link to="/classes" className="btn primary">Add your semester</Link>
    </section>
  );

  return (
    <div ref={pageRef} className={`page wide${!data && !error ? ' sketching' : inking ? ' inking' : ''}`} onContextMenu={openMenu} {...swipe}>
      {!wide && <PullMark />}
      <header className="cal-head">
        <div className="cal-title">
          {view !== 'day' && <TodayLeaf today={today} onToday={showsToday ? undefined : () => go(view, today)} />}
          <h1 ref={titleRef} className="cal-h1 display" aria-live="polite">{title}</h1>
        </div>
        <div className="cal-nav">
          <div className="seg" role="group" aria-label="View">
            {(['month', 'week', 'day'] as View[]).map((v) => (
              <button key={v} type="button" aria-pressed={v === view} onClick={() => go(v, anchor, true)}>{v[0].toUpperCase() + v.slice(1)}</button>
            ))}
          </div>
          <span className="spacer" />
          {view === 'day' && !showsToday && <button type="button" className="today-pill" onClick={() => go(view, today)}>Today</button>}
          <button type="button" className="icon-button" aria-label="Previous" onClick={() => go(view, step(view, anchor, -1, today))}><Icon name="left" /></button>
          <button type="button" className="icon-button" aria-label="Next" onClick={() => go(view, step(view, anchor, 1, today))}><Icon name="right" /></button>
        </div>
        <div className="cal-tools">
          <Menu label="Show or hide types" button={<><Icon name="filter" />{hidden.length > 0 && <span className="menu-dot" />}</>}>
            {() => (
              <>
                <div className="menu-title">Show on calendar</div>
                {ITEM_TYPES.map((t) => (
                  <button key={t} type="button" aria-pressed={!hidden.includes(t)} className="check-row" onClick={() => toggle(t)}>
                    <span className="label-text">{TYPE_LABELS[t]}</span>
                    <span className="check-box">{!hidden.includes(t) && <Icon name="check" size={15} />}</span>
                  </button>
                ))}
              </>
            )}
          </Menu>
          {tools}
        </div>
      </header>
      {hidden.length > 0 && (
        <p className="hidden-note">
          Hiding {hidden.map((t) => TYPE_LABELS[t].toLowerCase()).join(', ')}
          <button type="button" className="text-button" onClick={() => showTypes([])}>Show all</button>
        </p>
      )}
      {error && !notSaved && <p className="error">{error}</p>}
      <p className="sr-only" role="status">{notSaved && NOT_SAVED_YET}</p>
      {notSaved ? (
        <>
          <NotSaved view={view} from={from} to={to} month={anchor.slice(0, 7)} today={today} saved={savedAhead(tz)} />
          {view === 'month' && !wide && <DueSoon variant="home" />}
        </>
      ) : view === 'month' ? (
        wide ? (
          <>
            <MonthView from={from} to={to} month={anchor.slice(0, 7)} today={today} byDate={byDate} tz={tz} onOpen={open} onMove={(item, date) => move(item, movedTo(item, date, tz), true)} onDay={(d) => go('day', d)} />
            {start}
          </>
        ) : (
          <>
            <MonthView compact from={from} to={to} month={anchor.slice(0, 7)} today={today} selected={anchor} byDate={byDate} tz={tz} onOpen={open} onDay={(d) => go('month', d, true)} />
            {start}
            <DueSoon variant="home" />
            <Agenda className="agenda" days={agendaDays} today={today} byDate={byDate} tz={tz} onOpen={open} onToggle={swipeDone} onDay={(d) => go('day', d)} />
          </>
        )
      ) : hourGrid ? (
        <HourGrid
          days={view === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(from, i)) : [anchor]}
          today={today}
          byDate={byDate}
          tz={tz}
          onOpen={open}
          onMove={(item, start) => move(item, { start }, true)}
          onResize={resize}
          onPencil={pencilIn}
          onDay={view === 'week' ? (d) => go('day', d) : undefined}
        />
      ) : (
        <Agenda
          className={view === 'week' ? 'week' : 'day-view'}
          days={view === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(from, i)) : [anchor]}
          today={today}
          byDate={byDate}
          tz={tz}
          onOpen={open}
          onToggle={swipeDone}
          onDay={view === 'week' ? (d) => go('day', d) : undefined}
          relative={view !== 'week' || !wide}
          headings={view !== 'day'}
          empty={view === 'day' && isThisRange && !error ? emptyDay : undefined}
        />
      )}
      {!notSaved && (view === 'month' ? wide : hourGrid) && (
        <Walk view={view} days={dateRange(from, to)} month={anchor.slice(0, 7)} today={today} byDate={byDate} tz={tz} loaded={isThisRange} onTurn={(by) => go(view, step(view, anchor, by, today))} onToggle={checkOff} />
      )}
      {selected && (
        <ItemPopup item={selected} tz={tz} onClose={closeItem} onChanged={notifyDataChanged} onMove={(date) => move(selected, movedTo(selected, date, tz))} onComplete={(done) => complete(selected, done).then(closeItem)} onUndoFailed={(text) => setToast({ text })} />
      )}
      {inMenu && (
        <ItemMenu item={inMenu} spot={menu} onClose={closeMenu} onToggle={() => checkOff(inMenu)} onEdit={() => (isOnline() ? navigate(editPath(inMenu)) : setToast({ text: OFFLINE_EDIT }))} />
      )}
      <p className="sr-only" role="status">{said}</p>
      {toast && (
        <Toast onClose={closeToast} undo={toast.undo && undoToast}>
          <span>{toast.text}</span>
        </Toast>
      )}
    </div>
  );
}
