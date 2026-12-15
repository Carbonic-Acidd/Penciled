import { useEffect, useState, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { ColorPicker } from '../../components/color-picker';
import { WeekdayPicker } from '../../components/weekday-picker';
import { notifyDataChanged } from '../../lib/data-events';
import { navigate, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useSavedColors } from '../../lib/use-saved-colors';

type Pattern = { kind: 'meeting' | 'office_hours'; weekdays: number[]; start_time: string; end_time: string; location: string };
type State = {
  semesterId: string; name: string; teacher: string; teacherEmail: string; teacherPhone: string; location: string;
  color: string; startDate: string; endDate: string; patterns: Pattern[];
};

const emptyPattern = (kind: Pattern['kind']): Pattern => ({ kind, weekdays: [], start_time: '10:00', end_time: '11:00', location: '' });

export function ClassFormPage({ id }: { id?: string }) {
  const params = useSearchParams();
  const presetSemester = params.get('semester');
  const { colors, save: saveColor } = useSavedColors();
  const [semesters, setSemesters] = useState<Tables<'semesters'>[]>([]);
  const [state, setState] = useState<State | null>(null);
  const [oldPatternIds, setOldPatternIds] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const { data: sems } = await supabase.from('semesters').select('*').order('start_date', { ascending: false });
      setSemesters(sems ?? []);
      if (!id) {
        const sem = sems?.find((s) => s.id === presetSemester) ?? sems?.[0];
        return setState({
          semesterId: sem?.id ?? '', name: '', teacher: '', teacherEmail: '', teacherPhone: '', location: '', color: '#2563eb',
          startDate: sem?.start_date ?? '', endDate: sem?.end_date ?? '', patterns: [emptyPattern('meeting')],
        });
      }
      const { data, error } = await supabase.from('classes').select('*, class_patterns(*)').eq('id', id).single();
      if (error || !data) return setError(error?.message ?? 'Not found');
      setOldPatternIds(data.class_patterns.map((p) => p.id));
      setState({
        semesterId: data.semester_id, name: data.name, teacher: data.teacher ?? '', teacherEmail: data.teacher_email ?? '',
        teacherPhone: data.teacher_phone ?? '', location: data.location ?? '', color: data.color, startDate: data.start_date, endDate: data.end_date,
        patterns: data.class_patterns.map((p) => ({
          kind: p.kind as Pattern['kind'], weekdays: p.weekdays, start_time: p.start_time.slice(0, 5), end_time: p.end_time.slice(0, 5), location: p.location ?? '',
        })),
      });
    })();
  }, [id, presetSemester]);

  if (!state) return error ? <p className="error">{error}</p> : null;
  if (!semesters.length) return <p>Add a semester on the <a href="/classes">Classes</a> page first.</p>;
  const set = (patch: Partial<State>) => setState({ ...state, ...patch });
  const setPattern = (i: number, patch: Partial<Pattern>) => set({ patterns: state.patterns.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!state) return;
    const bad = state.patterns.find((p) => !p.weekdays.length || p.end_time <= p.start_time);
    if (bad) return setError('Each meeting or office-hours time needs at least one day and an end after its start.');
    setBusy(true);
    setError('');
    const row = {
      semester_id: state.semesterId, name: state.name.trim(), teacher: state.teacher.trim() || null, teacher_email: state.teacherEmail.trim() || null,
      teacher_phone: state.teacherPhone.trim() || null, location: state.location.trim() || null, color: state.color,
      start_date: state.startDate, end_date: state.endDate,
    };
    const saved = id
      ? await supabase.from('classes').update(row).eq('id', id).select('id').single()
      : await supabase.from('classes').insert(row).select('id').single();
    if (saved.error) {
      setBusy(false);
      return setError(saved.error.message);
    }
    const classId = saved.data.id;
    // Insert the new patterns before deleting the old ones, so a failure never leaves the class without its schedule.
    const inserted = await supabase.from('class_patterns').insert(
      state.patterns.map((p) => ({ class_id: classId, kind: p.kind, weekdays: p.weekdays, start_time: p.start_time, end_time: p.end_time, location: p.location.trim() || null })),
    );
    if (inserted.error) {
      setBusy(false);
      return setError(inserted.error.message);
    }
    if (oldPatternIds.length) await supabase.from('class_patterns').delete().in('id', oldPatternIds);
    setBusy(false);
    notifyDataChanged();
    navigate(`/classes/${classId}`);
  }

  async function remove() {
    if (!id || !confirm('Delete this class and all its coursework?')) return;
    await supabase.from('classes').delete().eq('id', id);
    notifyDataChanged();
    navigate('/classes');
  }

  const patternRows = (kind: Pattern['kind']) =>
    state.patterns.map((p, i) =>
      p.kind !== kind ? null : (
        <div key={i} className="pattern">
          <WeekdayPicker value={p.weekdays} onChange={(weekdays) => setPattern(i, { weekdays })} />
          <div className="row">
            <label>From<input type="time" required value={p.start_time} onChange={(e) => setPattern(i, { start_time: e.target.value })} /></label>
            <label>To<input type="time" required value={p.end_time} onChange={(e) => setPattern(i, { end_time: e.target.value })} /></label>
          </div>
          <label>Location (optional)<input value={p.location} onChange={(e) => setPattern(i, { location: e.target.value })} /></label>
          <button type="button" className="link" onClick={() => set({ patterns: state.patterns.filter((_, j) => j !== i) })}>Remove</button>
        </div>
      ),
    );

  return (
    <form className="form" onSubmit={submit}>
      <h2>{id ? 'Edit class' : 'New class'}</h2>
      <label>
        Semester
        <select value={state.semesterId} onChange={(e) => set({ semesterId: e.target.value })}>
          {semesters.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label>Name<input required value={state.name} onChange={(e) => set({ name: e.target.value })} /></label>
      <div className="row">
        <label>First meeting<input type="date" required value={state.startDate} onChange={(e) => set({ startDate: e.target.value })} /></label>
        <label>Last meeting<input type="date" required value={state.endDate} onChange={(e) => set({ endDate: e.target.value })} /></label>
      </div>
      <label>Location<input value={state.location} onChange={(e) => set({ location: e.target.value })} /></label>
      <div>Color</div>
      <ColorPicker value={state.color} onChange={(color) => set({ color: color ?? '#2563eb' })} saved={colors} onSave={saveColor} />
      <fieldset>
        <legend>Weekly meetings</legend>
        {patternRows('meeting')}
        <button type="button" onClick={() => set({ patterns: [...state.patterns, emptyPattern('meeting')] })}>+ Meeting time</button>
      </fieldset>
      <fieldset>
        <legend>Teacher</legend>
        <label>Name<input value={state.teacher} onChange={(e) => set({ teacher: e.target.value })} /></label>
        <label>Email<input type="email" value={state.teacherEmail} onChange={(e) => set({ teacherEmail: e.target.value })} /></label>
        <label>Phone<input type="tel" value={state.teacherPhone} onChange={(e) => set({ teacherPhone: e.target.value })} /></label>
      </fieldset>
      <fieldset>
        <legend>Office hours</legend>
        {patternRows('office_hours')}
        <button type="button" onClick={() => set({ patterns: [...state.patterns, emptyPattern('office_hours')] })}>+ Office hours</button>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" disabled={busy}>Save</button>
        <button type="button" onClick={() => history.back()}>Cancel</button>
        {id && <button type="button" className="danger" onClick={remove}>Delete class</button>}
      </div>
    </form>
  );
}
