import { useCallback, useEffect, useState } from 'react';
import type { Tables } from '../../../shared/database.types';
import type { ReviewResult } from '../../../shared/review';
import { utcToZoned, zonedToUtc } from '../../../shared/time';
import { WeekdayPicker } from '../../components/weekday-picker';
import { api } from '../../lib/api';
import { notifyDataChanged, useDataChanged } from '../../lib/data-events';
import { formatDateTime, formatWallTime, WEEKDAY_NAMES } from '../../lib/format';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';

type Item = Tables<'review_items'> & { classes: { name: string; color: string } | null };
type P = Record<string, unknown>;
const KIND_LABEL: Record<string, string> = { coursework_new: 'New', coursework_change: 'Changed', office_hours: 'Office hours', teacher_contact: 'Teacher contact' };

function Summary({ item, tz }: { item: Item; tz: string }) {
  const p = item.payload as P;
  const prev = item.previous as P | null;
  const due = (v: unknown) => formatDateTime(new Date(String(v)), tz);
  switch (item.kind) {
    case 'coursework_new':
      return <>{String(p.kind)}: <strong>{String(p.title)}</strong> · due {due(p.due_at)}{p.is_completed ? ' · already submitted' : ''}</>;
    case 'coursework_change':
      return (
        <>
          {String(p.kind)}: <strong>{String(p.title)}</strong>
          {prev && prev.title !== p.title && <span className="muted"> (was “{String(prev.title)}”)</span>} · due {due(p.due_at)}
          {prev && prev.due_at !== p.due_at && <span className="muted"> (was {due(prev.due_at)})</span>}
        </>
      );
    case 'office_hours':
      return <>{(p.weekdays as number[]).map((d) => WEEKDAY_NAMES[d]).join(', ')} {formatWallTime(String(p.start_time))}–{formatWallTime(String(p.end_time))}{p.location ? ` · ${String(p.location)}` : ''}</>;
    default:
      return <>{[p.teacher, p.teacher_email, p.teacher_phone].filter(Boolean).map(String).join(' · ')}</>;
  }
}

function Editor({ item, tz, classes, value, onChange }: { item: Item; tz: string; classes: { id: string; name: string }[]; value: P; onChange: (v: P) => void }) {
  const set = (patch: P) => onChange({ ...value, ...patch });
  if (item.kind === 'coursework_new' || item.kind === 'coursework_change') {
    const local = utcToZoned(new Date(String(value.due_at)), tz);
    const setDue = (date: string, time: string) => set({ due_at: zonedToUtc(date, time, tz).toISOString() });
    return (
      <div className="card">
        <label>Title<input value={String(value.title)} onChange={(e) => set({ title: e.target.value })} /></label>
        <div className="row">
          <label>Type
            <select value={String(value.kind)} onChange={(e) => set({ kind: e.target.value })}>
              {['assignment', 'quiz', 'exam', 'project'].map((k) => <option key={k}>{k}</option>)}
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
        <div className="row">
          <label>Date<input type="date" value={local.date} onChange={(e) => setDue(e.target.value, local.time)} /></label>
          <label>Time<input type="time" value={local.time} onChange={(e) => setDue(local.date, e.target.value)} /></label>
        </div>
      </div>
    );
  }
  if (item.kind === 'office_hours') {
    return (
      <div className="card">
        <WeekdayPicker value={value.weekdays as number[]} onChange={(weekdays) => set({ weekdays })} />
        <div className="row">
          <label>From<input type="time" value={String(value.start_time).slice(0, 5)} onChange={(e) => set({ start_time: e.target.value })} /></label>
          <label>To<input type="time" value={String(value.end_time).slice(0, 5)} onChange={(e) => set({ end_time: e.target.value })} /></label>
        </div>
        <label>Location<input value={String(value.location ?? '')} onChange={(e) => set({ location: e.target.value || null })} /></label>
      </div>
    );
  }
  return (
    <div className="card">
      <label>Teacher<input value={String(value.teacher ?? '')} onChange={(e) => set({ teacher: e.target.value || null })} /></label>
      <label>Email<input value={String(value.teacher_email ?? '')} onChange={(e) => set({ teacher_email: e.target.value || null })} /></label>
      <label>Phone<input value={String(value.teacher_phone ?? '')} onChange={(e) => set({ teacher_phone: e.target.value || null })} /></label>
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

  if (!items || !tz) return null;
  const dupes = items.filter((i) => i.is_likely_duplicate).map((i) => i.id);
  const rest = items.filter((i) => !i.is_likely_duplicate).map((i) => i.id);

  async function approveAll() {
    const approved = await decide('approve', rest, true);
    if (dupes.length) await decide('reject', dupes, false, approved);
  }

  return (
    <div>
      <div className="cal-bar">
        <h2 className="cal-title">Review ({items.length})</h2>
        <span className="spacer" />
        {items.length > 0 && (
          <>
            <button type="button" disabled={busy} onClick={approveAll}>
              Approve all{dupes.length ? ` (${rest.length}; reject ${dupes.length} likely duplicate${dupes.length === 1 ? '' : 's'})` : ` (${rest.length})`}
            </button>
            <button type="button" disabled={busy} onClick={() => decide('reject', items.map((i) => i.id))}>Reject all</button>
          </>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {!items.length && <p className="muted">Nothing waiting. New and changed Canvas items and syllabus findings show up here.</p>}
      <ul className="plain">
        {items.map((item) => (
          <li key={item.id} className="card review-item">
            <div>
              <span className="tag">{item.source === 'canvas' ? 'Canvas' : 'Syllabus'}</span>{' '}
              <span className="tag">{KIND_LABEL[item.kind]}</span>{' '}
              {item.is_likely_duplicate && <span className="tag warn">Likely duplicate of Canvas “{String((item.payload as P).duplicate_title ?? 'item')}”</span>}{' '}
              {item.classes && <><span className="color-dot" style={{ background: item.classes.color }} />{item.classes.name}</>}
            </div>
            <div><Summary item={{ ...item, payload: (editing[item.id] ?? item.payload) as Item['payload'] }} tz={tz} /></div>
            {editing[item.id] && (
              <Editor item={item} tz={tz} classes={classes} value={editing[item.id]} onChange={(v) => setEditing({ ...editing, [item.id]: v })} />
            )}
            <div className="actions">
              {item.is_likely_duplicate ? (
                <>
                  <button type="button" className="primary" disabled={busy} onClick={() => decide('reject', [item.id])}>Reject</button>
                  <button type="button" disabled={busy} onClick={() => decide('approve', [item.id], true)}>Approve anyway</button>
                </>
              ) : (
                <>
                  <button type="button" className="primary" disabled={busy} onClick={() => decide('approve', [item.id], true)}>{editing[item.id] ? 'Approve with changes' : 'Approve'}</button>
                  <button type="button" disabled={busy} onClick={() => decide('reject', [item.id])}>Reject</button>
                </>
              )}
              {!editing[item.id] && <button type="button" onClick={() => setEditing({ ...editing, [item.id]: { ...(item.payload as P) } })}>Edit</button>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
