import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import type { Tables } from '../../../shared/database.types';
import { todayIn, utcToZoned, zonedToUtc } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { notifyDataChanged } from '../../lib/data-events';
import { allowLeave, canLeave, navigate, useLeaveGuard, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';

type Kind = 'assignment' | 'quiz' | 'exam' | 'project';
type State = { classId: string; kind: Kind; title: string; date: string; time: string; duration: string; details: string; progress: string };
const KINDS: [Kind, string][] = [['assignment', 'Assignment'], ['quiz', 'Quiz'], ['exam', 'Exam'], ['project', 'Project']];

export function CourseworkFormPage({ id }: { id?: string }) {
  const tz = useProfile()?.timezone;
  const params = useSearchParams();
  const [classes, setClasses] = useState<Pick<Tables<'classes'>, 'id' | 'name'>[]>([]);
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  useLeaveGuard(dirty);
  const [showDetails, setShowDetails] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLParagraphElement>(null);
  const presetClass = params.get('class');
  const presetDate = params.get('date');

  useEffect(() => {
    if (!tz) return;
    (async () => {
      const { data: cls } = await supabase.from('classes').select('id, name').gte('end_date', todayIn(tz)).order('name');
      setClasses(cls ?? []);
      if (!id) {
        const date = presetDate && /^\d{4}-\d{2}-\d{2}$/.test(presetDate) ? presetDate : todayIn(tz);
        return setState({ classId: presetClass ?? '', kind: 'assignment', title: '', date, time: '23:59', duration: '', details: '', progress: '' });
      }
      const { data, error } = await supabase.from('coursework').select('*').eq('id', id).single();
      if (error || !data) return setError(error?.message ?? 'Not found');
      if (!cls?.some((c) => c.id === data.class_id)) {
        const { data: own } = await supabase.from('classes').select('id, name').eq('id', data.class_id).single();
        if (own) setClasses([...(cls ?? []), own]);
      }
      const due = utcToZoned(new Date(data.due_at), tz);
      setState({
        classId: data.class_id, kind: data.kind as Kind, title: data.title, date: due.date, time: due.time,
        duration: data.duration_minutes?.toString() ?? '', details: data.details ?? '', progress: data.progress?.toString() ?? '',
      });
    })();
  }, [id, tz, presetClass, presetDate]);

  if (!state || !tz) return error ? <div className="page"><p className="error">{error}</p></div> : <Squiggle />;
  const set = (patch: Partial<State>) => (setState({ ...state, ...patch }), setDirty(true));
  const exam = state.kind === 'exam';

  // The message sits at the bottom of the form: focus it and bring it to the middle of the screen.
  function fail(message: string) {
    flushSync(() => setError(message));
    errorRef.current?.focus({ preventScroll: true });
    errorRef.current?.scrollIntoView({ block: 'center' });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!state || !tz) return;
    if (!state.classId) return fail(classes.length ? 'Choose a class.' : 'Add a class first: coursework belongs to a class.');
    const row = {
      class_id: state.classId,
      kind: state.kind,
      title: state.title.trim(),
      due_at: zonedToUtc(state.date, state.time, tz).toISOString(),
      duration_minutes: state.kind === 'exam' && state.duration ? Number(state.duration) : null,
      details: state.details.trim() || null,
      progress: state.kind === 'project' && state.progress !== '' ? Math.max(0, Math.min(100, Number(state.progress))) : null,
    };
    setBusy(true);
    const { error } = id
      ? await supabase.from('coursework').update({ ...row, is_edited: true }).eq('id', id)
      : await supabase.from('coursework').insert(row);
    setBusy(false);
    if (error) {
      console.error(error);
      return fail('Couldn’t save it. Check your connection and try again.');
    }
    notifyDataChanged();
    allowLeave();
    navigate(`/?date=${state.date}`);
  }

  async function remove() {
    if (!id || !confirm('Delete this item?')) return;
    const { error } = await supabase.from('coursework').delete().eq('id', id);
    if (error) return fail('Couldn’t delete it. Check your connection and try again.');
    notifyDataChanged();
    allowLeave();
    navigate('/');
  }

  return (
    <form className="form page" onSubmit={submit}>
      <div className="form-bar">
        <button type="button" className="text-button" onClick={() => canLeave() && history.back()}>Cancel</button>
        <h1 className="display">{id ? 'Edit coursework' : 'New coursework'}</h1>
        <button type="submit" className="btn primary small" disabled={busy}>Save</button>
      </div>
      <label>
        Class
        <select required value={state.classId} onChange={(e) => set({ classId: e.target.value })}>
          {!state.classId && <option value="">{classes.length ? 'Choose a class' : 'No classes yet'}</option>}
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <div className="label">
        Type
        <div className="seg full" role="group" aria-label="Type">
          {KINDS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={state.kind === k} onClick={() => set({ kind: k })}>{label}</button>
          ))}
        </div>
      </div>
      <label>Title<input required autoFocus={!id && !!presetClass} value={state.title} onChange={(e) => set({ title: e.target.value })} /></label>
      <div className="two">
        <label>{exam ? 'Exam date' : 'Due date'}<input type="date" required value={state.date} onChange={(e) => set({ date: e.target.value })} /></label>
        <label>{exam ? 'Start time' : 'Due time'}<input type="time" required value={state.time} onChange={(e) => set({ time: e.target.value })} /></label>
      </div>
      {exam && (
        <label>Length (minutes)<input type="number" min={1} inputMode="numeric" value={state.duration} onChange={(e) => set({ duration: e.target.value })} /></label>
      )}
      {state.kind === 'project' && (
        <label>Progress (%)<input type="number" min={0} max={100} inputMode="numeric" value={state.progress} onChange={(e) => set({ progress: e.target.value })} /></label>
      )}
      {state.details || showDetails ? (
        <label>Details<textarea autoFocus={showDetails} rows={3} value={state.details} onChange={(e) => set({ details: e.target.value })} /></label>
      ) : (
        <div className="add-chips">
          <button type="button" className="add-chip" onClick={() => setShowDetails(true)}><Icon name="plus" size={16} /><span className="sr-only">Add </span>Details</button>
        </div>
      )}
      {error && <p ref={errorRef} className="error" role="alert" tabIndex={-1}>{error}</p>}
      {id && (
        <div className="danger-zone">
          <button type="button" className="text-button danger" onClick={remove}><Icon name="eraser" size={18} />Delete {state.kind}</button>
        </div>
      )}
    </form>
  );
}
