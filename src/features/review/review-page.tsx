import { useCallback, useEffect, useState } from 'react';
import type { Tables } from '../../../shared/database.types';
import type { ReviewResult } from '../../../shared/review';
import { utcToZoned, zonedToUtc } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Menu } from '../../components/menu';
import { WeekdayPicker } from '../../components/weekday-picker';
import { api } from '../../lib/api';
import { notifyDataChanged, useDataChanged } from '../../lib/data-events';
import { formatDateTime, formatWallTime, WEEKDAY_NAMES } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';

type Item = Tables<'review_items'> & { classes: { name: string; color: string } | null };
type P = Record<string, unknown>;
type SyncResult = { connected: false } | { connected: true; newItems: number; changedItems: number; unmatchedCourses: number };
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
            {kindLabel(p.kind)} · {p.kind === 'exam' ? '' : 'due '}<strong>{due(p.due_at)}</strong>
            {prev && prev.due_at !== p.due_at && <span className="was"> was {due(prev.due_at)}</span>}
            {p.is_completed ? ' · already submitted' : ''}
          </span>
        </>
      );
    case 'office_hours':
      return (
        <span className="review-when">
          <strong>{(p.weekdays as number[]).map((d) => WEEKDAY_NAMES[d]).join(', ')} {formatWallTime(String(p.start_time))}–{formatWallTime(String(p.end_time))}</strong>
          {p.location ? ` · ${String(p.location)}` : ''}
        </span>
      );
    default:
      return <span className="review-title">{[p.teacher, p.teacher_email, p.teacher_phone].filter(Boolean).map(String).join(' · ')}</span>;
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

  const load = useCallback(async () => {
    const [r, c] = await Promise.all([
      supabase.from('review_items').select('*, classes(name, color)').eq('status', 'pending').order('created_at'),
      supabase.from('classes').select('id, name').order('name'),
    ]);
    setItems((r.data ?? []) as Item[]);
    setClasses(c.data ?? []);
  }, []);
  useEffect(() => void load(), [load]);
  useDataChanged(load);

  // Returns the result line; `earlier` keeps a previous line in the status ("Approve all" makes two calls).
  async function decide(action: 'approve' | 'reject', ids: string[], withEdits = false, earlier = ''): Promise<string> {
    if (!ids.length) return earlier;
    setBusy(true);
    setMessage('');
    try {
      const edits = withEdits ? Object.fromEntries(ids.filter((id) => editing[id]).map((id) => [id, editing[id]])) : undefined;
      const r = await api<ReviewResult>('/api/review', { action, ids, edits });
      const line = [earlier, r.approved && `${r.approved} approved`, r.rejected && `${r.rejected} rejected`, r.failed.length && `${r.failed.length} failed: ${r.failed[0].error}`].filter(Boolean).join(', ');
      setMessage(line);
      const failed = new Set(r.failed.map((f) => f.id));
      setEditing((e) => Object.fromEntries(Object.entries(e).filter(([id]) => !ids.includes(id) || failed.has(id))));
      notifyDataChanged();
      return line;
    } catch (e) {
      setMessage((e as Error).message);
      return '';
    } finally {
      setBusy(false);
    }
  }

  async function checkCanvas() {
    setBusy(true);
    setMessage('');
    try {
      const r = await api<SyncResult>('/api/canvas-sync', {});
      notifyDataChanged();
      setMessage(!r.connected ? 'Canvas is not connected. Add your Calendar Feed link in Settings.' : `Checked Canvas: ${r.newItems} new, ${r.changedItems} changed.`);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!items || !tz) return null;
  const dupes = items.filter((i) => i.is_likely_duplicate).map((i) => i.id);
  const rest = items.filter((i) => !i.is_likely_duplicate).map((i) => i.id);

  async function approveAll() {
    const approved = await decide('approve', rest, true);
    if (dupes.length) await decide('reject', dupes, false, approved);
  }

  function rejectAll() {
    if (!items || !confirm(`Reject all ${items.length} item${items.length === 1 ? '' : 's'}?`)) return;
    void decide('reject', items.map((i) => i.id));
  }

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
        <span className="spacer" />
        {items.length > 0 && (
          <button type="button" className="btn primary small" disabled={busy} onClick={approveAll}>
            <Icon name="check" size={18} />Approve all ({rest.length})
          </button>
        )}
        <Menu label="More actions" button={<Icon name="more" />}>
          {(close) => (
            <>
              <button type="button" className="menu-item" disabled={busy} onClick={() => (close(), void checkCanvas())}>
                <Icon name="sync" />Check Canvas now
              </button>
              {items.length > 0 && (
                <button type="button" className="menu-item danger" disabled={busy} onClick={() => (close(), rejectAll())}>
                  <Icon name="close" />Reject all
                </button>
              )}
            </>
          )}
        </Menu>
      </div>
      {dupes.length > 0 && (
        <p className="page-sub">
          {dupes.length} likely duplicate{dupes.length === 1 ? '' : 's'} of Canvas items will be rejected by Approve all.
        </p>
      )}
      {message && <p className="setting-text" role="status">{message}</p>}
      {!items.length && (
        <div className="empty"><strong>All caught up</strong>New and changed Canvas items and syllabus findings show up here.</div>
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
              const tags = [item.source === 'syllabus' && 'From syllabus', KIND_TAG[item.kind]].filter(Boolean) as string[];
              const approve = () => decide('approve', [item.id], true);
              const reject = () => decide('reject', [item.id]);
              return (
                <li key={item.id} className="card review-item">
                  {(tags.length > 0 || item.is_likely_duplicate) && (
                    <div className="review-meta">
                      {tags.map((t) => <span key={t} className="tag">{t}</span>)}
                      {item.is_likely_duplicate && <span className="tag warn">Likely duplicate of “{String((item.payload as P).duplicate_title ?? 'a Canvas item')}”</span>}
                    </div>
                  )}
                  <div className="review-summary"><Summary item={{ ...item, payload: (edit ?? item.payload) as Item['payload'] }} tz={tz} /></div>
                  {edit && <Editor item={item} tz={tz} classes={classes} value={edit} onChange={(v) => setEditing({ ...editing, [item.id]: v })} />}
                  <div className="actions">
                    {item.is_likely_duplicate ? (
                      <>
                        <button type="button" className="btn small primary" disabled={busy} onClick={reject}><Icon name="close" size={18} />Reject</button>
                        <button type="button" className="btn small" disabled={busy} onClick={approve}><Icon name="check" size={18} />Approve anyway</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="btn small primary" disabled={busy} onClick={approve}><Icon name="check" size={18} />{edit ? 'Approve with changes' : 'Approve'}</button>
                        <button type="button" className="btn small" disabled={busy} onClick={reject}><Icon name="close" size={18} />Reject</button>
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
    </div>
  );
}
