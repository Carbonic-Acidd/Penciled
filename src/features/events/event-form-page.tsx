import { useEffect, useRef, useState, type FormEvent } from 'react';
import { flushSync } from 'react-dom';
import { todayIn, utcToZoned, weekdayOf, zonedToUtc } from '../../../shared/time';
import { ColorPicker } from '../../components/color-picker';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { WeekdayPicker } from '../../components/weekday-picker';
import { notifyDataChanged } from '../../lib/data-events';
import { keepLength } from '../../lib/format';
import { allowLeave, canLeave, goBack, navigate, useLeaveGuard, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { useSavedColors } from '../../lib/use-saved-colors';
import { withScheme } from './with-scheme';

type State = {
  title: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  multiDay: boolean;
  repeat: 'once' | 'weekly';
  weekdays: number[];
  repeatUntil: string;
  color: string | null;
  location: string;
  notes: string;
  link: string;
};
type Optional = 'location' | 'notes' | 'link';
const OPTIONAL: [Optional, string][] = [['location', 'Location'], ['notes', 'Notes'], ['link', 'Link']];

export function EventFormPage({ id }: { id?: string }) {
  const tz = useProfile()?.timezone;
  const params = useSearchParams();
  const { colors, save: saveColor } = useSavedColors();
  const [state, setState] = useState<State | null>(null);
  const [shown, setShown] = useState<Optional[]>([]);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  useLeaveGuard(dirty);
  const date = params.get('date');

  useEffect(() => {
    if (!tz) return;
    if (!id) {
      const d = date ?? todayIn(tz);
      setState({ title: '', startDate: d, startTime: '12:00', endDate: d, endTime: '13:00', multiDay: false, repeat: 'once', weekdays: [], repeatUntil: '', color: null, location: '', notes: '', link: '' });
      return;
    }
    supabase.from('events').select('*').eq('id', id).single().then(({ data, error }) => {
      if (error || !data) return setError(error?.message ?? 'Not found');
      const start = utcToZoned(new Date(data.starts_at), tz);
      const end = utcToZoned(new Date(new Date(data.starts_at).getTime() + data.duration_minutes * 60_000), tz);
      setState({
        title: data.title, startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time, multiDay: end.date !== start.date,
        repeat: data.repeat as State['repeat'], weekdays: data.weekdays, repeatUntil: data.repeat_until ?? '',
        color: data.color, location: data.location ?? '', notes: data.notes ?? '', link: data.link ?? '',
      });
    });
  }, [id, tz, date]);

  if (!state || !tz) return error ? <div className="page"><p className="error">{error}</p></div> : <Squiggle />;
  const set = (patch: Partial<State>) => (setState({ ...state, ...patch }), setDirty(true));
  const visible = (f: Optional) => !!state[f] || shown.includes(f);

  const endDate = state.multiDay ? state.endDate : state.startDate;
  const startsAt = zonedToUtc(state.startDate, state.startTime, tz);
  const duration = Math.round((zonedToUtc(endDate, state.endTime, tz).getTime() - startsAt.getTime()) / 60_000);
  const badEnd = !!error && duration <= 0;

  // The message sits at the bottom of the form: focus it and bring it to the middle of the screen.
  function fail(message: string) {
    flushSync(() => setError(message));
    errorRef.current?.focus({ preventScroll: true });
    errorRef.current?.scrollIntoView({ block: 'center' });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!state || !tz) return;
    if (duration <= 0) return fail('The end must be after the start.');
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
      link: withScheme(state.link.trim()) || null,
    };
    setBusy(true);
    const { error } = id
      ? await supabase.from('events').update({ ...row, is_edited: true }).eq('id', id)
      : await supabase.from('events').insert(row);
    setBusy(false);
    if (error) {
      console.error(error);
      return fail('Couldn’t save the event. Check your connection and try again.');
    }
    notifyDataChanged();
    allowLeave();
    navigate(`/?date=${state.startDate}`);
  }

  async function remove() {
    if (!id || !confirm(state?.repeat === 'weekly' ? 'Delete this event? It repeats weekly, so every week is removed. This can’t be undone.' : 'Delete this event? This can’t be undone.')) return;
    const { error } = await supabase.from('events').delete().eq('id', id);
    if (error) return fail('Couldn’t delete the event. Check your connection and try again.');
    notifyDataChanged();
    allowLeave();
    navigate('/');
  }

  return (
    <form className="form page" onSubmit={submit}>
      <div className="form-bar">
        <button type="button" className="text-button" onClick={() => canLeave() && goBack()}>Cancel</button>
        <h1 className="display">{id ? 'Edit event' : 'New event'}</h1>
        <button type="submit" className="btn primary small" disabled={busy}>Save</button>
      </div>
      <label>Title<input required autoFocus={!id} value={state.title} onChange={(e) => set({ title: e.target.value })} /></label>
      <label>{state.multiDay ? 'Start date' : state.repeat === 'weekly' ? 'Starts' : 'Date'}<input type="date" required value={state.startDate} onChange={(e) => set({ startDate: e.target.value, endDate: e.target.value > state.endDate ? e.target.value : state.endDate })} /></label>
      {state.multiDay && <label>End date<input type="date" required min={state.startDate} value={state.endDate} onChange={(e) => set({ endDate: e.target.value })} /></label>}
      <div className="two">
        <label>Start<input type="time" required value={state.startTime} onChange={(e) => set({ startTime: e.target.value, ...(!state.multiDay && { endTime: keepLength(state.startTime, state.endTime, e.target.value) }) })} /></label>
        <label>End<input type="time" required aria-invalid={badEnd || undefined} aria-describedby={badEnd ? 'event-form-error' : undefined} value={state.endTime} onChange={(e) => set({ endTime: e.target.value })} /></label>
      </div>
      <label className="check-line">
        <input type="checkbox" checked={state.multiDay} onChange={(e) => set({ multiDay: e.target.checked, endDate: e.target.checked && state.endDate < state.startDate ? state.startDate : state.endDate })} />
        Multiple days
      </label>
      <div className="label">
        Repeat
        <div className="seg full" role="group" aria-label="Repeat">
          <button type="button" aria-pressed={state.repeat === 'once'} onClick={() => set({ repeat: 'once' })}>Once</button>
          <button type="button" aria-pressed={state.repeat === 'weekly'} onClick={() => set({ repeat: 'weekly' })}>Weekly</button>
        </div>
      </div>
      {state.repeat === 'weekly' && (
        <>
          <div className="label">
            On
            <WeekdayPicker value={state.weekdays.length ? state.weekdays : [weekdayOf(state.startDate)]} onChange={(weekdays) => set({ weekdays })} />
          </div>
          <label>Until (optional)<input type="date" value={state.repeatUntil} onChange={(e) => set({ repeatUntil: e.target.value })} /></label>
        </>
      )}
      <div className="label">
        Color
        <ColorPicker value={state.color} onChange={(color) => set({ color })} saved={colors} onSave={saveColor} allowNone />
      </div>
      {visible('location') && <label>Location<input autoFocus={shown.includes('location')} value={state.location} onChange={(e) => set({ location: e.target.value })} /></label>}
      {visible('notes') && <label>Notes<textarea autoFocus={shown.includes('notes')} rows={3} value={state.notes} onChange={(e) => set({ notes: e.target.value })} /></label>}
      {visible('link') && <label>Link<input autoFocus={shown.includes('link')} inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} value={state.link} onChange={(e) => set({ link: e.target.value })} /></label>}
      {OPTIONAL.some(([f]) => !visible(f)) && (
        <div className="add-chips">
          {OPTIONAL.filter(([f]) => !visible(f)).map(([f, label]) => (
            <button key={f} type="button" className="add-chip" onClick={() => setShown([...shown, f])}><Icon name="plus" size={16} /><span className="sr-only">Add </span>{label}</button>
          ))}
        </div>
      )}
      {error && <p ref={errorRef} id="event-form-error" className="error" role="alert" tabIndex={-1}>{error}</p>}
      {id && (
        <div className="danger-zone">
          <button type="button" className="text-button danger" onClick={remove}><Icon name="eraser" size={18} />Delete event</button>
        </div>
      )}
    </form>
  );
}
