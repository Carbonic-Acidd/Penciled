import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode, type TouchEvent } from 'react';
import { flushSync } from 'react-dom';
import { COURSEWORK_LABELS } from '../../../shared/coursework';
import type { Tables } from '../../../shared/database.types';
import { importKeepsTime, snapToMeeting, timeChanged } from '../../../shared/replace-class';
import { doneOnApprove, type ReviewResult } from '../../../shared/review';
import { utcToZoned, zonedToUtc } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { announce, Toast } from '../../components/toast';
import { WeekdayPicker } from '../../components/weekday-picker';
import { api } from '../../lib/api';
import { cachedCanvas, fetchCanvas } from '../../lib/canvas';
import { erase, eraseItem } from '../../lib/erase';
import { useCached } from '../../lib/cache';
import { notifyDataChanged, setItemHidden, useDataChanged, useHiddenItems } from '../../lib/data-events';
import { formatDateTime, formatWallTime, WEEKDAY_NAMES } from '../../lib/format';
import { Link, useLeaveGuard } from '../../lib/router';
import { settle } from '../../lib/settle';
import { supabase } from '../../lib/supabase';
import { useNow } from '../../lib/use-now';
import { useProfile } from '../../lib/use-profile';
import { flyToCalendar, leave, slideOut, wait } from './leave';

type Item = Tables<'review_items'> & { classes: { name: string; color: string } | null };
type P = Record<string, unknown>;
type ClassRow = Pick<Tables<'classes'>, 'id' | 'name' | 'start_date' | 'end_date'> & { class_patterns: Pick<Tables<'class_patterns'>, 'id' | 'kind' | 'weekdays' | 'start_time' | 'end_time' | 'location'>[] };
type SyncResult = { connected: false } | { connected: true; newItems: number; changedItems: number; unmatchedCourses: number };
// One user action's decisions, so the toast can undo all of them; `title` and `color` belong to a single decided item.
type Step = { approved: number; rejected: number; ids: string[]; refused: string[]; skipped: number; title?: string; color?: string };
const NO_STEP: Step = { approved: 0, rejected: 0, ids: [], refused: [], skipped: 0 };
const KIND_TITLE: Record<string, string> = { office_hours: 'Office hours', teacher_contact: 'Teacher contact' };
const kindLabel = (k: unknown) => COURSEWORK_LABELS[String(k)] ?? String(k);
const itemName = (i: Item) => String((i.payload as P).title ?? `${KIND_TITLE[i.kind]}${i.classes ? `, ${i.classes.name}` : ''}`);
const isCoursework = (i: Item) => i.kind === 'coursework_new' || i.kind === 'coursework_change';
// A swipe past this share of the card's width decides it.
const SWIPE_SHARE = 0.33;
// The spinner shows at least this long, so a quick check still reads as one.
const MIN_CHECK_MS = 900;

/** Due date order; items without one (office hours, teacher contact) last, in the order they came. */
const dueOrder = (i: Item) => (isCoursework(i) ? Date.parse(String((i.payload as P).due_at)) : Infinity);
const byDue = (items: Item[]) => [...items].sort((a, b) => dueOrder(a) - dueOrder(b));

/**
 * The card's text: the name, then the class, type and source, then when. `item.payload` is the edited payload while
 * editing; `original` the one queued. `done` is the past-due chip's state (null: no chip).
 */
function Summary({ item, original, tz, classes, done, onDone }: { item: Item; original: P; tz: string; classes: ClassRow[]; done: boolean | null; onDone: () => void }) {
  const p = item.payload as P;
  const prev = item.previous as P | null;
  const due = (v: unknown) => formatDateTime(new Date(String(v)), tz);
  let kind = '';
  let when: ReactNode;
  if (isCoursework(item) && !p.due_at) {
    kind = kindLabel(p.kind);
    when = <strong>No date and time yet</strong>;
  } else if (isCoursework(item)) {
    // Show where approving will put it: an exam or quiz on a class day takes the class's slot (server/review/apply.ts).
    const cls = classes.find((c) => c.id === (p.class_id ?? item.class_id));
    const keepTime = timeChanged(original.due_at, p.due_at, tz) || importKeepsTime(item.source, p, tz);
    const slot = cls && snapToMeeting({ kind: String(p.kind), due_at: String(p.due_at), duration_minutes: (p.duration_minutes as number | null) ?? null }, { ...cls, patterns: cls.class_patterns }, tz, keepTime);
    const at = slot ? slot.due_at : p.due_at;
    kind = `${kindLabel(p.kind)}${slot ? ' · in place of class' : ''}`;
    when = (
      <>
        <strong>{due(at)}</strong>
        {prev && Date.parse(String(prev.due_at)) !== Date.parse(String(at)) && <s><span className="sr-only">was </span>{due(prev.due_at)}</s>}
      </>
    );
  } else if (item.kind === 'office_hours' && !((p.weekdays as number[]).length && p.start_time && p.end_time)) {
    when = <strong>{(p.weekdays as number[]).length ? 'No start or end time yet' : 'No day yet'}</strong>;
  } else if (item.kind === 'office_hours') {
    when = <strong>{(p.weekdays as number[]).map((d) => WEEKDAY_NAMES[d]).join(', ')} {formatWallTime(String(p.start_time))}–{formatWallTime(String(p.end_time))}{p.location ? `, ${String(p.location)}` : ''}</strong>;
  } else {
    when = <strong>{[p.teacher, p.teacher_email, p.teacher_phone].filter(Boolean).map(String).join(', ')}</strong>;
  }
  return (
    <>
      <p className="review-meta">
        {item.classes && <span className="class-tag"><span className="color-dot" />{item.classes.name}</span>}
        {kind && <span>{kind}</span>}
        {item.kind === 'coursework_change' && <span className="review-source">Changed</span>}
        {item.source === 'syllabus' && <span className="review-source"><Icon name="note" size={13} />Syllabus</span>}
      </p>
      <p className="review-when">
        {when}
        {done !== null && (
          <button type="button" className="done-chip" aria-pressed={done} onClick={onDone} title={done ? 'Past due, so it goes in as done. Tap to add it as not done.' : 'Goes in as not done. Tap to add it as done.'}>
            <svg viewBox="0 0 20 20" aria-hidden><circle cx="10" cy="10" r="8" /><path d="M6 10.4l2.7 2.7L14 7.6" pathLength={20} /></svg>
            Past due
          </button>
        )}
      </p>
    </>
  );
}

function Editor({ item, tz, classes, value, onChange }: { item: Item; tz: string; classes: { id: string; name: string }[]; value: P; onChange: (v: P) => void }) {
  const set = (patch: P) => onChange({ ...value, ...patch });
  if (isCoursework(item)) {
    const due = (value.due as { date: string; time: string } | undefined) ?? utcToZoned(new Date(String(value.due_at)), tz);
    const setDue = (date: string, time: string) => set({ due: { date, time }, due_at: date && time ? zonedToUtc(date, time, tz).toISOString() : '' });
    return (
      <div className="review-editor">
        <label>Title<input value={String(value.title)} onChange={(e) => set({ title: e.target.value })} /></label>
        <div className="two">
          <label>Type
            <select value={String(value.kind)} onChange={(e) => set({ kind: e.target.value })}>
              {Object.entries(COURSEWORK_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
          {item.kind === 'coursework_new' && (
            <label>Class
              <select value={String(value.class_id ?? item.class_id)} onChange={(e) => set({ class_id: e.target.value })}>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className="two">
          <label>Date<input type="date" value={due.date} onChange={(e) => setDue(e.target.value, due.time)} /></label>
          <label>Time<input type="time" value={due.time} onChange={(e) => setDue(due.date, e.target.value)} /></label>
        </div>
      </div>
    );
  }
  if (item.kind === 'office_hours') {
    return (
      <div className="review-editor">
        <WeekdayPicker value={value.weekdays as number[]} onChange={(weekdays) => set({ weekdays })} />
        <div className="two">
          <label>From<input type="time" value={String(value.start_time).slice(0, 5)} onChange={(e) => set({ start_time: e.target.value })} /></label>
          <label>To<input type="time" value={String(value.end_time).slice(0, 5)} onChange={(e) => set({ end_time: e.target.value })} /></label>
        </div>
        <label>Location<input value={String(value.location ?? '')} onChange={(e) => set({ location: e.target.value || null })} /></label>
      </div>
    );
  }
  return (
    <div className="review-editor">
      <label>Teacher<input value={String(value.teacher ?? '')} onChange={(e) => set({ teacher: e.target.value || null })} /></label>
      <label>Email<input type="email" value={String(value.teacher_email ?? '')} onChange={(e) => set({ teacher_email: e.target.value || null })} /></label>
      <label>Phone<input type="tel" value={String(value.teacher_phone ?? '')} onChange={(e) => set({ teacher_phone: e.target.value || null })} /></label>
    </div>
  );
}

/**
 * A card you can swipe on a phone: right approves (the class color shows underneath), left rejects (eraser pink).
 * Vertical scrolling is left alone; touches that start on a button or field never swipe.
 */
function SwipeCard({ className, disabled, onSwipe, children }: { className: string; disabled: boolean; onSwipe: (dir: 1 | -1, card: HTMLElement) => void; children: ReactNode }) {
  const card = useRef<HTMLElement>(null);
  const start = useRef<{ x: number; y: number; mode: 'unknown' | 'swipe' | 'scroll' } | null>(null);
  const dx = useRef(0);
  const set = (px: number) => {
    dx.current = px;
    const el = card.current!;
    const item = el.parentElement!;
    el.style.setProperty('--dx', `${px}px`);
    item.classList.toggle('swiping', px !== 0);
    item.classList.toggle('swipe-ok', px > 0);
    item.classList.toggle('swipe-no', px < 0);
    item.classList.toggle('armed', Math.abs(px) > el.offsetWidth * SWIPE_SHARE);
  };
  const onTouchStart = (e: TouchEvent) => {
    if (disabled || (e.target as Element).closest('button, input, select, .review-editor')) return;
    start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, mode: 'unknown' };
  };
  const onTouchMove = (e: TouchEvent) => {
    const s = start.current;
    if (!s) return;
    const x = e.touches[0].clientX - s.x;
    const y = e.touches[0].clientY - s.y;
    if (s.mode === 'unknown' && Math.max(Math.abs(x), Math.abs(y)) > 10) s.mode = Math.abs(x) > Math.abs(y) ? 'swipe' : 'scroll';
    if (s.mode === 'swipe') set(x);
  };
  const onTouchEnd = () => {
    const swiped = start.current?.mode === 'swipe' && Math.abs(dx.current) > card.current!.offsetWidth * SWIPE_SHARE;
    start.current = null;
    if (swiped) return onSwipe(dx.current > 0 ? 1 : -1, card.current!);
    set(0);
  };
  const onTouchCancel = () => {
    start.current = null;
    set(0);
  };
  return (
    <article ref={card} className={className} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchCancel}>
      {children}
    </article>
  );
}

const hasEdits = (edit: P, payload: P) => Object.keys(edit).some((field) => {
  if (field === 'due') return false;
  if (field === 'due_at') return Date.parse(String(edit.due_at)) !== Date.parse(String(payload.due_at));
  return JSON.stringify(edit[field] ?? null) !== JSON.stringify(payload[field] ?? null);
});

const NO_CLASSES: ClassRow[] = [];

async function fetchReview() {
  const [r, c] = await Promise.all([
    supabase.from('review_items').select('*, classes(name, color)').eq('status', 'pending').order('created_at'),
    supabase.from('classes').select('id, name, start_date, end_date, class_patterns(id, kind, weekdays, start_time, end_time, location)').order('name'),
  ]);
  const failed = r.error ?? c.error;
  if (failed) throw failed;
  return { items: r.data as Item[], classes: c.data };
}

export function ReviewPage() {
  const tz = useProfile()?.timezone;
  // Shared cache (not saved for offline: approving needs the server anyway).
  const now = useNow();
  const { data, error: loadError } = useCached('review', fetchReview);
  const items = data?.items ?? null;
  const classes = data?.classes ?? NO_CLASSES;
  const hidden = useHiddenItems();
  // What's drawn: the fetched list, changed through settle() so cards that come or go move the rest smoothly.
  const [shown, setShown] = useState(items);
  // Cards that arrived while the page was open (a Canvas check): they get the highlighter wash once.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  // Ids coming back by Undo: those don't get the wash.
  const returning = useRef(new Set<string>());
  const decidedElsewhere = useRef(new Set<string>());
  if (!shown && items) setShown(items);
  useEffect(() => {
    if (!shown || !items || items === shown) return;
    const t = setTimeout(() => {
      const had = new Set(shown.map((i) => i.id));
      const arrived = items.filter((i) => !had.has(i.id) && !returning.current.has(i.id)).map((i) => i.id);
      returning.current.clear();
      settle(() => flushSync(() => {
        setShown(items);
        if (arrived.length) setFresh(new Set(arrived));
      }));
      decidedElsewhere.current.forEach((id) => setItemHidden(id, false));
      decidedElsewhere.current.clear();
    });
    return () => clearTimeout(t);
  }, [items, shown]);
  const visible = byDue((shown ?? []).filter((i) => !hidden.has(i.id)));

  const [editing, setEditing] = useState<Record<string, P>>({});
  // The past-due chip, where the user flipped it: item id → add as done.
  const [marks, setMarks] = useState<Record<string, boolean>>({});
  const isEdited = (i: Item) => {
    const payload = i.payload as P;
    const edit = editing[i.id] ?? {};
    return hasEdits(edit, payload) || (i.id in marks && marks[i.id] !== doneOnApprove({ ...payload, ...edit }, now));
  };
  useLeaveGuard(visible.some(isEdited));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [syncMessage, setSyncMessage] = useState('');
  // 'checking': the check is a spinner; 'none': it just came back with nothing new (the check pops back).
  const [check, setCheck] = useState<'idle' | 'checking' | 'none'>('idle');
  const leaving = useRef(new Set<string>());
  const [canvasStatus, setCanvasStatus] = useState(() => cachedCanvas()?.status ?? null);
  const loadCanvasStatus = useCallback((fresh: boolean) => {
    fetchCanvas(fresh).then(({ status }) => status && setCanvasStatus(status)).catch(() => {});
  }, []);
  useEffect(() => loadCanvasStatus(false), [loadCanvasStatus]);
  const needsCanvas = canvasStatus !== null && !canvasStatus.connected && !canvasStatus.usingFixtures;
  const offersCanvas = needsCanvas && !visible.length;
  useDataChanged(useCallback(() => {
    if (offersCanvas) loadCanvasStatus(true);
  }, [offersCanvas, loadCanvasStatus]));
  // True when the list empties while the page is open, so the empty-state check draws itself only then.
  const [cleared, setCleared] = useState(false);
  const [seen, setSeen] = useState(visible.length);
  if (shown && visible.length !== seen) {
    setSeen(visible.length);
    setCleared(seen > 0 && visible.length === 0);
  }
  const [toast, setToast] = useState<Step | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  // The edits approving sends. New coursework that was edited or had its chip flipped says outright whether it goes in
  // done: as the chip shows while it's past due, never once moved to a date still ahead.
  const editsFor = (ids: string[]) => {
    const out = Object.fromEntries(ids.map((id) => {
      const e: P = { ...editing[id] };
      const item = shown?.find((i) => i.id === id);
      if (item?.kind === 'coursework_new' && (editing[id] || id in marks)) {
        const p = { ...(item.payload as P), ...editing[id] };
        e.is_completed = Date.parse(String(p.due_at)) < Date.now() && (marks[id] ?? doneOnApprove(p));
      }
      return [id, e];
    }).filter(([, e]) => Object.keys(e).length));
    return Object.keys(out).length ? out : undefined;
  };

  // Shows the result in an Undo toast; `prev` merges an earlier step in ("Approve all" makes two calls).
  async function decide(action: 'approve' | 'reject', ids: string[], withEdits = false, prev: Step = NO_STEP): Promise<Step> {
    if (!ids.length) return prev;
    setBusy(true);
    if (prev === NO_STEP) setMessage('');
    try {
      const r = await api<ReviewResult>('/api/review', { action, ids, edits: withEdits ? editsFor(ids) : undefined });
      const failed = new Set(r.failed.map((f) => f.id));
      r.skipped?.forEach((id) => decidedElsewhere.current.add(id));
      const step: Step = {
        approved: prev.approved + r.approved, rejected: prev.rejected + r.rejected, refused: [...prev.refused, ...failed],
        ids: [...prev.ids, ...ids.filter((id) => !failed.has(id) && !r.skipped?.includes(id))],
        skipped: prev.skipped + ids.length - r.approved - r.rejected - r.failed.length,
      };
      const one = step.ids.length === 1 && items?.find((i) => i.id === step.ids[0]);
      if (one) Object.assign(step, { title: itemName(withEdits ? { ...one, payload: { ...(one.payload as P), ...editing[one.id] } as Item['payload'] } : one), color: one.classes?.color });
      setMessage([r.failed.length && `${r.failed.length} failed: ${r.failed[0].error}`, step.skipped && `${step.skipped} already handled somewhere else.`].filter(Boolean).join(' '));
      if (step.approved + step.rejected) setToast(step);
      setEditing((e) => Object.fromEntries(Object.entries(e).filter(([id]) => !ids.includes(id) || failed.has(id))));
      notifyDataChanged();
      return step;
    } catch (e) {
      setMessage((e as Error).message);
      return { ...prev, refused: [...prev.refused, ...ids] };
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!toast) return;
    setToast(null);
    setBusy(true);
    try {
      const r = await api<ReviewResult>('/api/review', { action: 'undo', ids: toast.ids });
      setMessage(r.failed.length ? `Couldn't undo ${r.failed.length}: ${r.failed[0].error}` : '');
      // Each card slides back into its place: at once if the list still has it, else when the list reloads.
      toast.ids.forEach((id) => returning.current.add(id));
      settle(() => toast.ids.forEach((id) => setItemHidden(id, false)));
      notifyDataChanged();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function checkCanvas() {
    if (check === 'checking') return;
    setCleared(false);
    setCheck('checking');
    setSyncMessage('');
    try {
      const [r] = await Promise.all([api<SyncResult>('/api/canvas-sync', {}), wait(MIN_CHECK_MS)]);
      notifyDataChanged();
      if (!r.connected) {
        setCheck('idle');
        setCanvasStatus({ connected: false, usingFixtures: false, hint: null });
        announce('Canvas is not connected.');
        return setSyncMessage('Canvas is not connected. Add your Calendar Feed link in Settings.');
      }
      announce(`Checked Canvas: ${r.newItems} new, ${r.changedItems} changed.`);
      if (r.newItems + r.changedItems) return setCheck('idle');
      setCheck('none');
      setTimeout(() => setCheck((c) => (c === 'none' ? 'idle' : c)), 2000);
    } catch (e) {
      setCheck('idle');
      setSyncMessage((e as Error).message);
    }
  }

  if (loadError && !items) return <div className="page"><p className="error">{loadError}</p></div>;
  if (!shown || !tz) return <Squiggle />;
  const dupes = visible.filter((i) => i.is_likely_duplicate).map((i) => i.id);
  const rest = visible.filter((i) => !i.is_likely_duplicate).map((i) => i.id);
  const cardOf = (id: string) => document.querySelector<HTMLElement>(`.review-item[data-item-id="${CSS.escape(id)}"]`);

  // One card: it leaves (its animation), the cards below close up, then the server decides; if that fails it comes back.
  async function decideOne(item: Item, action: 'approve' | 'reject', leaving$: () => Promise<() => void>) {
    if (busy || leaving.current.has(item.id)) return;
    leaving.current.add(item.id);
    setBusy(true); // through the animation too, so nothing is decided twice and the first Undo isn't lost
    try {
      const restore = await leaving$();
      const step = await decide(action, [item.id], action === 'approve');
      if (step.refused.length) restore();
    } finally {
      setBusy(false);
      leaving.current.delete(item.id);
    }
  }
  const approveOne = (item: Item) => decideOne(item, 'approve', () => leave([item.id], flyToCalendar(cardOf(item.id))));
  const rejectOne = (item: Item) => decideOne(item, 'reject', () => eraseItem(item.id));
  const swipeOne = (item: Item, dir: 1 | -1, card: HTMLElement) => decideOne(item, dir > 0 ? 'approve' : 'reject', () => leave([item.id], slideOut(card, dir)));

  // Every card: the ones on screen leave one after another (approved fly to the calendar, rejected are erased), then
  // the list closes up at once and the server decides.
  async function decideAll(approve: boolean) {
    if (busy) return;
    setBusy(true);
    const ids = visible.map((i) => i.id);
    const onScreen = (el: HTMLElement | null) => { const r = el?.getBoundingClientRect(); return !!r && r.bottom > 0 && r.top < innerHeight; };
    const motions = ids.map((id, k) => {
      const card = cardOf(id);
      if (!onScreen(card)) return null;
      const out = approve && !dupes.includes(id) ? () => flyToCalendar(card) : () => erase(card);
      return wait(Math.min(k, 8) * 70).then(out);
    });
    try {
      const restore = await leave(ids, Promise.all(motions));
      const first = approve ? await decide('approve', rest, true) : await decide('reject', ids);
      const kept = first.refused.length ? dupes : [];
      const step = approve && !kept.length ? await decide('reject', dupes, false, first) : first;
      restore([...step.refused, ...kept]);
    } finally {
      setBusy(false);
    }
  }

  function rejectAll() {
    if (!confirm(`Reject all ${visible.length} item${visible.length === 1 ? '' : 's'}?`)) return;
    void decideAll(false);
  }

  // flushSync so focus moves before the page's focus recovery sees the old button gone; settle so the cards below
  // make room smoothly while the editor opens.
  function startEdit(e: MouseEvent<HTMLButtonElement>, item: Item) {
    const card = e.currentTarget.closest('.review-item');
    settle(() => flushSync(() => setEditing({ ...editing, [item.id]: { ...(item.payload as P) } })));
    card?.querySelector<HTMLElement>('.review-editor :is(input, select, button)')?.focus();
  }
  function cancelEdit(id: string) {
    settle(() => flushSync(() => setEditing(Object.fromEntries(Object.entries(editing).filter(([k]) => k !== id)))));
    document.getElementById(`edit-${id}`)?.focus();
  }

  const checkButton = (
    <button type="button" className={`text-button check-canvas${check === 'checking' ? ' checking' : ''}${check === 'none' ? ' nothing-new' : ''}`} aria-disabled={check === 'checking'} onClick={checkCanvas}>
      <Icon name={check === 'none' ? 'check' : 'sync'} size={16} />
      {check === 'checking' ? 'Checking…' : check === 'none' ? 'Nothing new' : 'Check Canvas now'}
    </button>
  );

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Inbox</h1>
        {visible.length > 0 && <span className="badge">{visible.length}<span className="sr-only"> waiting</span></span>}
      </div>
      {visible.length > 0 && (
        <div className="inbox-bar">
          <button type="button" className="btn primary" disabled={busy} onClick={() => decideAll(true)}>
            <Icon name="check" size={18} />Approve all ({rest.length})
          </button>
          <button type="button" className="text-button" disabled={busy} onClick={rejectAll}>Reject all</button>
        </div>
      )}
      <p className="inbox-message" role="status">{message}</p>
      {!visible.length && (
        <div className="inbox-empty">
          <svg className={`inbox-check${cleared ? ' drawn' : ''}${check === 'checking' ? ' checking' : ''}${check === 'none' ? ' popped' : ''}`} viewBox="0 0 64 64" aria-hidden>
            <path className="blob" d="M32 6c14 0 25 9.5 25 25.5S46.5 58 31 58 7 48 7 32.5 18 6 32 6z" />
            <g className="spin"><circle className="ring" cx="32" cy="32" r="24" pathLength={100} /></g>
            <path className="mark" d="M20 33.5l8.5 8.5L45 23" pathLength={40} />
          </svg>
          <strong className="display">{needsCanvas && !cleared ? 'Nothing to review' : 'All caught up'}</strong>
          {needsCanvas ? (
            <>
              <p className="inbox-message">Connect Canvas to see your assignments here.</p>
              <Link to="/settings" className="btn primary">Connect Canvas</Link>
            </>
          ) : checkButton}
          <span className="inbox-message" role="status">{needsCanvas ? '' : syncMessage}</span>
        </div>
      )}
      <ul className="review-list" data-settle data-unsaved={visible.some((i) => i.id in editing || i.id in marks) || undefined}>
        {visible.map((item) => {
          const edit = editing[item.id];
          const p = (edit ?? item.payload) as P;
          const pastDue = item.kind === 'coursework_new' && Date.parse(String(p.due_at)) < now.getTime();
          const done = pastDue ? (marks[item.id] ?? doneOnApprove(p, now)) : null;
          // Card buttons repeat on every card; this names the item they act on.
          const desc = `review-${item.id}`;
          const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || !edit || !(e.target as Element).closest('.review-editor')) return;
            e.preventDefault();
            cancelEdit(item.id);
          };
          const approve = <button type="button" className={`btn small${item.is_likely_duplicate ? '' : ' strong'}`} aria-describedby={desc} disabled={busy} onClick={() => approveOne(item)}><Icon name="check" size={18} />{item.is_likely_duplicate ? 'Approve anyway' : edit ? 'Approve with changes' : 'Approve'}</button>;
          const reject = <button type="button" className={`btn small${item.is_likely_duplicate ? ' strong' : ''}`} aria-describedby={desc} disabled={busy} onClick={() => rejectOne(item)}><Icon name="eraser" size={18} />Reject</button>;
          return (
            <li key={item.id} className="review-item" data-item-id={item.id} style={item.classes ? ({ '--c': item.classes.color } as CSSProperties) : undefined} onKeyDown={onKeyDown}>
              <div className="review-under" aria-hidden><span className="ok"><Icon name="check" size={22} />Approve</span><span className="no">Reject<Icon name="eraser" size={22} /></span></div>
              <SwipeCard className={`card review-card${item.is_likely_duplicate ? ' dupe' : ''}${done ? ' is-done' : ''}${fresh.has(item.id) ? ' fresh' : ''}`} disabled={busy} onSwipe={(dir, card) => swipeOne(item, dir, card)}>
                <div className="review-top">
                  <h3 className="review-title" id={desc}>
                    {itemName({ ...item, payload: p as Item['payload'] })}
                    {item.kind === 'coursework_change' && (item.previous as P | null)?.title !== p.title && <span className="was"> was “{String((item.previous as P).title)}”</span>}
                  </h3>
                  {edit ? (
                    <button type="button" className="icon-button review-edit" aria-label="Cancel edit" aria-describedby={desc} onClick={() => cancelEdit(item.id)}><Icon name="close" size={18} /></button>
                  ) : (
                    <button type="button" className="icon-button review-edit" id={`edit-${item.id}`} aria-label="Edit" aria-describedby={desc} onClick={(e) => startEdit(e, item)}><Icon name="edit" size={18} /></button>
                  )}
                </div>
                {item.is_likely_duplicate && <p className="review-dupe">Likely duplicate of “{String((item.payload as P).duplicate_title ?? 'a Canvas item')}”</p>}
                <Summary item={{ ...item, payload: p as Item['payload'] }} original={item.payload as P} tz={tz} classes={classes} done={done} onDone={() => setMarks({ ...marks, [item.id]: !done })} />
                {edit && <Editor item={item} tz={tz} classes={classes} value={edit} onChange={(v) => setEditing({ ...editing, [item.id]: v })} />}
                <div className="actions">{item.is_likely_duplicate ? <>{reject}{approve}</> : <>{approve}{reject}</>}</div>
              </SwipeCard>
            </li>
          );
        })}
      </ul>
      {visible.length > 0 && (
        <div className="inbox-foot">
          {checkButton}
          <span className="inbox-message" role="status">{syncMessage}</span>
        </div>
      )}
      {toast && (
        <Toast key={toast.ids.join()} onClose={closeToast} undo={undo} color={toast.approved && !toast.rejected ? toast.color : undefined}>
          <span>
            {toast.title
              ? `${toast.approved ? 'Approved' : 'Rejected'}: ${toast.title}`
              : [toast.approved && `${toast.approved} approved`, toast.rejected && `${toast.rejected} rejected`].filter(Boolean).join(', ')}
          </span>
        </Toast>
      )}
    </div>
  );
}
