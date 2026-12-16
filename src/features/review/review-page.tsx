import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import type { ReviewResult } from '../../../shared/review';
import { utcToZoned, zonedToUtc } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { Toast } from '../../components/toast';
import { WeekdayPicker } from '../../components/weekday-picker';
import { api } from '../../lib/api';
import { erase } from '../../lib/erase';
import { notifyDataChanged, useDataChanged } from '../../lib/data-events';
import { formatDateTime, formatWallTime, WEEKDAY_NAMES } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';

type Item = Tables<'review_items'> & { classes: { name: string; color: string } | null };
type P = Record<string, unknown>;
type SyncResult = { connected: false } | { connected: true; newItems: number; changedItems: number; unmatchedCourses: number };
// One user action's decisions, so the toast can undo all of them.
type Step = { approved: number; rejected: number; ids: string[] };
const NO_STEP: Step = { approved: 0, rejected: 0, ids: [] };
// "Canvas" and "New" are the default, so they get no tag.
const KIND_TAG: Record<string, string> = { coursework_change: 'Changed', office_hours: 'Office hours', teacher_contact: 'Teacher contact' };
const COURSEWORK_KINDS: Record<string, string> = { assignment: 'Assignment', quiz: 'Quiz', exam: 'Exam', project: 'Project' };
const kindLabel = (k: unknown) => COURSEWORK_KINDS[String(k)] ?? String(k);

function Summary({ item, tz }: { item: Item; tz: string }) {
  const p = item.payload as P;
  const prev = item.previous as P | null;
  const due = (v: unknown) => formatDateTime(new Date(String(v)), tz);
  switch (item.kind) {
    case 'coursework_new':
    case 'coursework_change':
      return (
        <>
          <span className="review-title">
            {String(p.title)}
            {prev && prev.title !== p.title && <span className="was"> was “{String(prev.title)}”</span>}
          </span>
          <span className="review-when">
            {kindLabel(p.kind)}, {p.kind === 'exam' ? '' : 'due '}<strong>{due(p.due_at)}</strong>
            {prev && prev.due_at !== p.due_at && <span className="was"> was {due(prev.due_at)}</span>}
          </span>
        </>
      );
    case 'office_hours':
      return (
        <span className="review-when">
          <strong>{(p.weekdays as number[]).map((d) => WEEKDAY_NAMES[d]).join(', ')} {formatWallTime(String(p.start_time))}–{formatWallTime(String(p.end_time))}</strong>
          {p.location ? `, ${String(p.location)}` : ''}
        </span>
      );
    default:
      return <span className="review-title">{[p.teacher, p.teacher_email, p.teacher_phone].filter(Boolean).map(String).join(', ')}</span>;
  }
}

function Editor({ item, tz, classes, value, onChange }: { item: Item; tz: string; classes: { id: string; name: string }[]; value: P; onChange: (v: P) => void }) {
  const set = (patch: P) => onChange({ ...value, ...patch });
  if (item.kind === 'coursework_new' || item.kind === 'coursework_change') {
    const local = utcToZoned(new Date(String(value.due_at)), tz);
    const setDue = (date: string, time: string) => set({ due_at: zonedToUtc(date, time, tz).toISOString() });
    return (
      <div className="review-editor">
        <label>Title<input value={String(value.title)} onChange={(e) => set({ title: e.target.value })} /></label>
        <div className="two">
          <label>Type
            <select value={String(value.kind)} onChange={(e) => set({ kind: e.target.value })}>
              {Object.entries(COURSEWORK_KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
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
          <label>Date<input type="date" value={local.date} onChange={(e) => setDue(e.target.value, local.time)} /></label>
          <label>Time<input type="time" value={local.time} onChange={(e) => setDue(local.date, e.target.value)} /></label>
        </div>
        {item.kind === 'coursework_new' && (
          <label className="check-line">
            <input type="checkbox" checked={!!value.is_completed} onChange={(e) => set({ is_completed: e.target.checked })} />
            Already done
          </label>
        )}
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

export function ReviewPage() {
  const tz = useProfile()?.timezone;
  const [items, setItems] = useState<Item[] | null>(null);
  const [classes, setClasses] = useState<{ id: string; name: string }[]>([]);
  const [editing, setEditing] = useState<Record<string, P>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [syncMessage, setSyncMessage] = useState('');
  // True when the list empties while the page is open, so the empty-state check draws itself only then.
  const [cleared, setCleared] = useState(false);
  const count = useRef<number | null>(null);
  const [toast, setToast] = useState<Step | null>(null);
  const closeToast = useCallback(() => setToast(null), []);

  const load = useCallback(async () => {
    const [r, c] = await Promise.all([
      supabase.from('review_items').select('*, classes(name, color)').eq('status', 'pending').order('created_at'),
      supabase.from('classes').select('id, name').order('name'),
    ]);
    const rows = (r.data ?? []) as Item[];
    setCleared(!!count.current && !rows.length);
    count.current = rows.length;
    setItems(rows);
    setClasses(c.data ?? []);
  }, []);
  useEffect(() => void load(), [load]);
  useDataChanged(load);

  // Shows the result in an Undo toast; `prev` merges an earlier step in ("Approve all" makes two calls).
  async function decide(action: 'approve' | 'reject', ids: string[], withEdits = false, prev: Step = NO_STEP): Promise<Step> {
    if (!ids.length) return prev;
    setBusy(true);
    if (prev === NO_STEP) setMessage('');
    try {
      const edits = withEdits ? Object.fromEntries(ids.filter((id) => editing[id]).map((id) => [id, editing[id]])) : undefined;
      const r = await api<ReviewResult>('/api/review', { action, ids, edits });
      const failed = new Set(r.failed.map((f) => f.id));
      const step = { approved: prev.approved + r.approved, rejected: prev.rejected + r.rejected, ids: [...prev.ids, ...ids.filter((id) => !failed.has(id))] };
      if (r.failed.length) setMessage(`${r.failed.length} failed: ${r.failed[0].error}`);
      if (step.approved + step.rejected) setToast(step);
      setEditing((e) => Object.fromEntries(Object.entries(e).filter(([id]) => !ids.includes(id) || failed.has(id))));
      notifyDataChanged();
      return step;
    } catch (e) {
      setMessage((e as Error).message);
      return prev;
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
      notifyDataChanged();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function checkCanvas() {
    setBusy(true);
    setSyncMessage('');
    try {
      const r = await api<SyncResult>('/api/canvas-sync', {});
      notifyDataChanged();
      setSyncMessage(!r.connected ? 'Canvas is not connected. Add your Calendar Feed link in Settings.' : `Checked Canvas: ${r.newItems} new, ${r.changedItems} changed.`);
    } catch (e) {
      setSyncMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!items || !tz) return <Squiggle />;
  const dupes = items.filter((i) => i.is_likely_duplicate).map((i) => i.id);
  const rest = items.filter((i) => !i.is_likely_duplicate).map((i) => i.id);

  async function approveAll() {
    await decide('reject', dupes, false, await decide('approve', rest, true));
  }

  function rejectAll() {
    if (!items || !confirm(`Reject all ${items.length} item${items.length === 1 ? '' : 's'}?`)) return;
    void decide('reject', items.map((i) => i.id));
  }

  // The card is erased first, then rejected; if the reject fails it comes back.
  async function rejectOne(e: MouseEvent<HTMLButtonElement>, id: string) {
    const card = e.currentTarget.closest('.review-item');
    await erase(card);
    card?.setAttribute('hidden', '');
    const step = await decide('reject', [id]);
    if (!step.ids.includes(id)) {
      card?.classList.remove('erasing');
      card?.removeAttribute('hidden');
    }
  }

  const checkButton = (
    <button type="button" className="text-button" disabled={busy} onClick={checkCanvas}><Icon name="sync" size={16} />Check Canvas now</button>
  );

  // One section per class, "Other" (no class) last.
  const groups = new Map<string, { name: string; color?: string; items: Item[] }>();
  for (const item of items) {
    const key = item.classes ? item.class_id! : '';
    if (!groups.has(key)) groups.set(key, { name: item.classes?.name ?? 'Other', color: item.classes?.color, items: [] });
    groups.get(key)!.items.push(item);
  }
  const sections = [...groups.entries()].sort(([a, x], [b, y]) => (a === '' ? 1 : b === '' ? -1 : x.name.localeCompare(y.name)));

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Inbox</h1>
        {items.length > 0 && <span className="badge">{items.length}</span>}
      </div>
      {items.length > 0 && (
        <div className="inbox-bar">
          <button type="button" className="btn primary" disabled={busy} onClick={approveAll}>
            <Icon name="check" size={18} />Approve all ({rest.length})
          </button>
          <button type="button" className="text-button" disabled={busy} onClick={rejectAll}>Reject all</button>
          {dupes.length > 0 && (
            <p className="inbox-note">
              {dupes.length} likely duplicate{dupes.length === 1 ? '' : 's'} of Canvas items will be rejected by Approve all.
            </p>
          )}
        </div>
      )}
      <p className="inbox-message" role="status">{message}</p>
      {!items.length && (
        <div className="inbox-empty">
          <svg className={`inbox-check${cleared ? ' drawn' : ''}`} viewBox="0 0 64 64" aria-hidden>
            <path className="blob" d="M32 6c14 0 25 9.5 25 25.5S46.5 58 31 58 7 48 7 32.5 18 6 32 6z" />
            <path className="mark" d="M20 33.5l8.5 8.5L45 23" pathLength={40} />
          </svg>
          <strong className="display">All caught up</strong>
          <span>New and changed Canvas items and syllabus findings show up here.</span>
          {checkButton}
          <span className="inbox-message" role="status">{syncMessage}</span>
        </div>
      )}
      {sections.map(([key, group]) => (
        <section key={key || 'other'} className="section">
          <div className="section-head">
            {group.color && <span className="color-dot" style={{ ['--c' as string]: group.color }} />}
            <h2 className="section-title">{group.name}</h2>
          </div>
          <ul className="review-list">
            {group.items.map((item) => {
              const edit = editing[item.id];
              const pastDue = item.kind === 'coursework_new' && !!(edit ?? (item.payload as P)).is_completed && 'Past due, added as done';
              const tags = [item.source === 'syllabus' && 'From syllabus', KIND_TAG[item.kind], pastDue].filter(Boolean) as string[];
              const approve = () => decide('approve', [item.id], true);
              const reject = (e: MouseEvent<HTMLButtonElement>) => rejectOne(e, item.id);
              return (
                <li key={item.id} className={`card review-item${item.is_likely_duplicate ? ' dupe' : ''}`}>
                  {item.is_likely_duplicate && (
                    <p className="review-dupe"><strong>Likely duplicate</strong> of “{String((item.payload as P).duplicate_title ?? 'a Canvas item')}”</p>
                  )}
                  {tags.length > 0 && (
                    <div className="review-meta">
                      {tags.map((t) => <span key={t} className="tag">{t}</span>)}
                    </div>
                  )}
                  <div className="review-summary"><Summary item={{ ...item, payload: (edit ?? item.payload) as Item['payload'] }} tz={tz} /></div>
                  {edit && <Editor item={item} tz={tz} classes={classes} value={edit} onChange={(v) => setEditing({ ...editing, [item.id]: v })} />}
                  <div className="actions">
                    {item.is_likely_duplicate ? (
                      <>
                        <button type="button" className="btn small strong" disabled={busy} onClick={reject}><Icon name="eraser" size={18} />Reject</button>
                        <button type="button" className="btn small" disabled={busy} onClick={approve}><Icon name="check" size={18} />Approve anyway</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="btn small strong" disabled={busy} onClick={approve}><Icon name="check" size={18} />{edit ? 'Approve with changes' : 'Approve'}</button>
                        <button type="button" className="btn small" disabled={busy} onClick={reject}><Icon name="eraser" size={18} />Reject</button>
                      </>
                    )}
                    <span className="spacer" />
                    {edit ? (
                      <button type="button" className="text-button" onClick={() => setEditing(Object.fromEntries(Object.entries(editing).filter(([id]) => id !== item.id)))}>Cancel edit</button>
                    ) : (
                      <button type="button" className="text-button" onClick={() => setEditing({ ...editing, [item.id]: { ...(item.payload as P) } })}><Icon name="edit" size={16} />Edit</button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {items.length > 0 && (
        <div className="inbox-foot">
          {checkButton}
          <span className="inbox-message" role="status">{syncMessage}</span>
        </div>
      )}
      {toast && (
        <Toast key={toast.ids.join()} onClose={closeToast} ms={8000}>
          <span>{[toast.approved && `${toast.approved} approved`, toast.rejected && `${toast.rejected} rejected`].filter(Boolean).join(', ')}</span>
          <button type="button" className="toast-action" onClick={undo}>Undo</button>
        </Toast>
      )}
    </div>
  );
}
