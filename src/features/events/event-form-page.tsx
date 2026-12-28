import { useEffect, useRef, useState, type FormEvent } from 'react';
import { weeklyIn } from '../../../shared/recurrence';
import { addDays, todayIn, utcToZoned, weekdayOf, wholeDays, wholeDayTimes, zonedToUtc } from '../../../shared/time';
import { ColorPicker } from '../../components/color-picker';
import { FormBar, useFinish, useFormError } from '../../components/form-bar';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { WeekdayPicker } from '../../components/weekday-picker';
import { trackEdits } from '../../lib/edited-fields';
import { keepLength } from '../../lib/format';
import { useLeaveGuard, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { useSavedColors } from '../../lib/use-saved-colors';
import { newEventTimes, savedEventPath } from './new-event';
import { withScheme } from './with-scheme';

type State = {
  title: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  multiDay: boolean;
  allDay: boolean;
  repeat: 'once' | 'weekly';
  weekdays: number[];
  repeatUntil: string;
  color: string | null;
  location: string;
  notes: string;
  link: string;
};
type Optional = 'location' | 'notes' | 'link' | 'color';
const OPTIONAL: [Optional, string][] = [['location', 'Location'], ['notes', 'Notes'], ['link', 'Link'], ['color', 'Color']];

const weekdaysOf = (s: State) => (s.weekdays.length || !s.startDate ? s.weekdays : [weekdayOf(s.startDate)]);
const HOUR_WHEN_TIMED = { startTime: '12:00', endTime: '13:00' };

function timesOf(s: State, tz: string): { startsAt: Date | null; endsAt: Date | null } {
  const endDate = s.multiDay ? s.endDate : s.startDate;
  if (s.allDay) return s.startDate && endDate >= s.startDate ? wholeDayTimes({ from: s.startDate, to: endDate }, tz) : { startsAt: null, endsAt: null };
  return {
    startsAt: s.startDate && s.startTime ? zonedToUtc(s.startDate, s.startTime, tz) : null,
    endsAt: endDate && s.endTime ? zonedToUtc(endDate, s.endTime, tz) : null,
  };
}

function withoutMidnightEnd({ multiDay, startDate, endDate, endTime }: State): Partial<State> {
  if (!multiDay || endTime !== '00:00' || endDate <= startDate) return {};
  const lastDay = addDays(endDate, -1);
  return { ...HOUR_WHEN_TIMED, endDate: lastDay, multiDay: lastDay > startDate };
}

const REPEATS = ['starts_at', 'repeat', 'weekdays', 'repeat_until', 'timezone'] as const;
const rowOf = (s: State, startsAt: Date, endsAt: Date, timezone: string) => ({
  title: s.title.trim(),
  starts_at: startsAt.toISOString(),
  duration_minutes: Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000),
  repeat: s.repeat,
  weekdays: s.repeat === 'weekly' ? weekdaysOf(s) : [],
  repeat_until: s.repeat === 'weekly' && s.repeatUntil ? s.repeatUntil : null,
  timezone,
  color: s.color,
  location: s.location.trim() || null,
  notes: s.notes.trim() || null,
  link: withScheme(s.link.trim()) || null,
});

export function EventFormPage({ id }: { id?: string }) {
  return <EventForm key={useSearchParams().toString()} id={id} />;
}

function EventForm({ id }: { id?: string }) {
  const tz = useProfile()?.timezone;
  const params = useSearchParams();
  const { colors, save: saveColor } = useSavedColors();
  const [state, setState] = useState<State | null>(null);
  const [shown, setShown] = useState<Optional[]>([]);
  const { error, setError, errorRef, fail } = useFormError();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  useLeaveGuard(dirty);
  const finish = useFinish();
  const [start, end, view] = ['start', 'end', 'view'].map((name) => params.get(name));
  const [newId] = useState(() => crypto.randomUUID());
  const date = params.get('date');
  const editsOf = useRef<ReturnType<typeof trackEdits<ReturnType<typeof rowOf>>>>(null);
  const elsewhere = useRef(false);

  useEffect(() => {
    if (!tz) return;
    if (!id) {
      setState({ title: '', ...newEventTimes({ date, start, end, today: todayIn(tz) }), allDay: false, repeat: 'once', weekdays: [], repeatUntil: '', color: null, location: '', notes: '', link: '' });
      return;
    }
    let live = true;
    supabase.from('events').select('*').eq('id', id).single().then(({ data, error }) => {
      if (!live) return;
      if (error || !data) return setError(error?.message ?? 'Not found');
      const startsAt = new Date(data.starts_at);
      const endsAt = new Date(startsAt.getTime() + data.duration_minutes * 60_000);
      const start = utcToZoned(startsAt, tz);
      const end = utcToZoned(endsAt, tz);
      const days = wholeDays(startsAt, endsAt, tz);
      const repeats = weeklyIn(data, tz);
      elsewhere.current = data.timezone !== tz;
      const loaded: State = {
        title: data.title, startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time, multiDay: end.date !== start.date, allDay: !!days,
        ...(days && { ...HOUR_WHEN_TIMED, endDate: days.to, multiDay: days.to > days.from }),
        repeat: data.repeat as State['repeat'], weekdays: repeats.weekdays, repeatUntil: repeats.until ?? '',
        color: data.color, location: data.location ?? '', notes: data.notes ?? '', link: data.link ?? '',
      };
      const shown = timesOf(loaded, tz);
      editsOf.current = trackEdits(rowOf(loaded, shown.startsAt ?? startsAt, shown.endsAt ?? endsAt, tz));
      setState(loaded);
    });
    return () => void (live = false);
  }, [id, tz, date, start, end, setError]);

  if (!state || !tz) return error ? <div className="page"><p className="error">{error}</p></div> : <Squiggle />;
  const set = (patch: Partial<State>) => (setState({ ...state, ...patch }), setDirty(true));
  const visible = (f: Optional) => !!state[f] || shown.includes(f);
  const setColor = (color: string | null) => {
    setShown((fields) => [...fields, 'color']);
    set({ color });
  };

  const { startsAt, endsAt } = timesOf(state, tz);
  const badEnd = !!error && !!startsAt && !!endsAt && endsAt <= startsAt;
  const weekdays = weekdaysOf(state);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!state || !tz) return;
    if (!state.title.trim()) return fail('Give the event a title.');
    if (!startsAt || !endsAt) return fail('Choose a date and time.');
    if (endsAt <= startsAt) return fail('The end must be after the start.');
    const row = rowOf(state, startsAt, endsAt, tz);
    const together = elsewhere.current ? [...REPEATS] : state.repeat === 'weekly' && !state.weekdays.length ? ['starts_at' as const, 'weekdays' as const] : [];
    setBusy(true);
    const { data: saved, error } = id
      ? await supabase.from('events').update({ ...editsOf.current?.(row, together), is_edited: true }).eq('id', id).select('id').maybeSingle()
      : await supabase.from('events').upsert({ ...row, id: newId }).select('id').maybeSingle();
    setBusy(false);
    if (error) {
      console.error(error);
      return fail('Couldn’t save the event. Check your connection and try again.');
    }
    if (!saved) return fail('This event has been deleted, so your changes can’t be saved.');
    finish(savedEventPath(view, state.startDate));
  }

  async function remove() {
    if (!id || !confirm(state?.repeat === 'weekly' ? 'Delete this event? It repeats weekly, so every week is removed. This can’t be undone.' : 'Delete this event? This can’t be undone.')) return;
    const { error } = await supabase.from('events').delete().eq('id', id);
    if (error) return fail('Couldn’t delete the event. Check your connection and try again.');
    finish('/');
  }

  return (
    <form className="form page" onSubmit={submit}>
      <FormBar title={id ? 'Edit event' : 'New event'} busy={busy} />
      <label>Title<input required autoFocus={!id} value={state.title} onChange={(e) => set({ title: e.target.value })} /></label>
      <label>{state.multiDay ? 'Start date' : state.repeat === 'weekly' ? 'Starts' : 'Date'}<input type="date" required value={state.startDate} onChange={(e) => set({ startDate: e.target.value, endDate: e.target.value > state.endDate ? e.target.value : state.endDate })} /></label>
      {state.multiDay && <label>End date<input type="date" required min={state.startDate} value={state.endDate} onChange={(e) => set({ endDate: e.target.value })} /></label>}
      <label className="check-line">
        <input type="checkbox" checked={state.allDay} onChange={(e) => set(e.target.checked ? { allDay: true, ...withoutMidnightEnd(state) } : { allDay: false })} />
        All day
      </label>
      {!state.allDay && <div className="two">
        <label>Start<input type="time" required value={state.startTime} onChange={(e) => set({ startTime: e.target.value, ...(!state.multiDay && { endTime: keepLength(state.startTime, state.endTime, e.target.value) }) })} /></label>
        <label>End<input type="time" required aria-invalid={badEnd || undefined} aria-describedby={badEnd ? 'event-form-error' : undefined} value={state.endTime} onChange={(e) => set({ endTime: e.target.value })} /></label>
      </div>}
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
            <WeekdayPicker value={weekdays} onChange={(weekdays) => set({ weekdays })} />
          </div>
          <label>Until (optional)<input type="date" value={state.repeatUntil} onChange={(e) => set({ repeatUntil: e.target.value })} /></label>
        </>
      )}
      {visible('location') && <label>Location<input autoFocus={shown.includes('location')} value={state.location} onChange={(e) => set({ location: e.target.value })} /></label>}
      {visible('notes') && <label>Notes<textarea autoFocus={shown.includes('notes')} rows={3} value={state.notes} onChange={(e) => set({ notes: e.target.value })} /></label>}
      {visible('link') && <label>Link<input autoFocus={shown.includes('link')} inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} value={state.link} onChange={(e) => set({ link: e.target.value })} /></label>}
      {visible('color') && (
        <div className="label">
          <span>Color{!state.color && <span className="muted">, yellow until you pick one</span>}</span>
          <ColorPicker autoFocus={shown.includes('color')} value={state.color} onChange={setColor} saved={colors} onSave={saveColor} />
        </div>
      )}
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
