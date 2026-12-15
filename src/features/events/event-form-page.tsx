import { useEffect, useState, type FormEvent } from 'react';
import { todayIn, utcToZoned, weekdayOf, zonedToUtc } from '../../../shared/time';
import { ColorPicker } from '../../components/color-picker';
import { WeekdayPicker } from '../../components/weekday-picker';
import { notifyDataChanged } from '../../lib/data-events';
import { navigate, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { useSavedColors } from '../../lib/use-saved-colors';

type State = {
  title: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  repeat: 'once' | 'weekly';
  weekdays: number[];
  repeatUntil: string;
  color: string | null;
  location: string;
  notes: string;
  link: string;
};

export function EventFormPage({ id }: { id?: string }) {
  const tz = useProfile()?.timezone;
  const params = useSearchParams();
  const { colors, save: saveColor } = useSavedColors();
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const date = params.get('date');

  useEffect(() => {
    if (!tz) return;
    if (!id) {
      const d = date ?? todayIn(tz);
      setState({ title: '', startDate: d, startTime: '12:00', endDate: d, endTime: '13:00', repeat: 'once', weekdays: [], repeatUntil: '', color: null, location: '', notes: '', link: '' });
      return;
    }
    supabase.from('events').select('*').eq('id', id).single().then(({ data, error }) => {
      if (error || !data) return setError(error?.message ?? 'Not found');
      const start = utcToZoned(new Date(data.starts_at), tz);
      const end = utcToZoned(new Date(new Date(data.starts_at).getTime() + data.duration_minutes * 60_000), tz);
      setState({
        title: data.title, startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time,
        repeat: data.repeat as State['repeat'], weekdays: data.weekdays, repeatUntil: data.repeat_until ?? '',
        color: data.color, location: data.location ?? '', notes: data.notes ?? '', link: data.link ?? '',
      });
    });
  }, [id, tz, date]);

  if (!state || !tz) return error ? <p className="error">{error}</p> : null;
  const set = (patch: Partial<State>) => setState({ ...state, ...patch });

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!state || !tz) return;
    const startsAt = zonedToUtc(state.startDate, state.startTime, tz);
    const duration = Math.round((zonedToUtc(state.endDate, state.endTime, tz).getTime() - startsAt.getTime()) / 60_000);
    if (duration <= 0) return setError('The end must be after the start.');
    const weekdays = state.repeat === 'weekly' ? (state.weekdays.length ? state.weekdays : [weekdayOf(state.startDate)]) : [];
    const row = {
      title: state.title.trim(),
      starts_at: startsAt.toISOString(),
      duration_minutes: duration,
      repeat: state.repeat,
      weekdays,
      repeat_until: state.repeat === 'weekly' && state.repeatUntil ? state.repeatUntil : null,
      color: state.color,
      location: state.location.trim() || null,
      notes: state.notes.trim() || null,
      link: state.link.trim() || null,
    };
    setBusy(true);
    const { error } = id
      ? await supabase.from('events').update({ ...row, is_edited: true }).eq('id', id)
      : await supabase.from('events').insert(row);
    setBusy(false);
    if (error) return setError(error.message);
    notifyDataChanged();
    navigate(`/?date=${state.startDate}`);
  }

  async function remove() {
    if (!id || !confirm('Delete this event?')) return;
    await supabase.from('events').delete().eq('id', id);
    notifyDataChanged();
    navigate('/');
  }

  return (
    <form className="form" onSubmit={submit}>
      <h2>{id ? 'Edit event' : 'New event'}</h2>
      <label>Name<input required value={state.title} onChange={(e) => set({ title: e.target.value })} /></label>
      <div className="row">
        <label>Date<input type="date" required value={state.startDate} onChange={(e) => set({ startDate: e.target.value, endDate: e.target.value > state.endDate ? e.target.value : state.endDate })} /></label>
        <label>Start<input type="time" required value={state.startTime} onChange={(e) => set({ startTime: e.target.value })} /></label>
      </div>
      <div className="row">
        <label>End date<input type="date" required value={state.endDate} onChange={(e) => set({ endDate: e.target.value })} /></label>
        <label>End<input type="time" required value={state.endTime} onChange={(e) => set({ endTime: e.target.value })} /></label>
      </div>
      <label>
        Repeat
        <select value={state.repeat} onChange={(e) => set({ repeat: e.target.value as State['repeat'] })}>
          <option value="once">Once</option>
          <option value="weekly">Weekly</option>
        </select>
      </label>
      {state.repeat === 'weekly' && (
        <>
          <WeekdayPicker value={state.weekdays} onChange={(weekdays) => set({ weekdays })} />
          <label>Until (optional)<input type="date" value={state.repeatUntil} onChange={(e) => set({ repeatUntil: e.target.value })} /></label>
        </>
      )}
      <div>Color</div>
      <ColorPicker value={state.color} onChange={(color) => set({ color })} saved={colors} onSave={saveColor} allowNone />
      <label>Location<input value={state.location} onChange={(e) => set({ location: e.target.value })} /></label>
      <label>Notes<textarea rows={3} value={state.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
      <label>Link<input type="url" value={state.link} onChange={(e) => set({ link: e.target.value })} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="submit" disabled={busy}>Save</button>
        <button type="button" onClick={() => history.back()}>Cancel</button>
        {id && <button type="button" className="danger" onClick={remove}>Delete</button>}
      </div>
    </form>
  );
}
