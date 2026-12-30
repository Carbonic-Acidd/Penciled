import { useEffect, useRef, useState, type FormEvent } from 'react';
import { weeklyIn } from '../../../shared/recurrence';
import { todayIn, utcToZoned, weekdayOf, zonedToUtc } from '../../../shared/time';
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
import { happensBy, isDate, moveEndDate, newEventTimes, savedEventPath, type ShowDay } from './new-event';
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
type Optional = 'location' | 'notes' | 'link' | 'color';
const OPTIONAL: [Optional, string][] = [['location', 'Location'], ['notes', 'Notes'], ['link', 'Link'], ['color', 'Color']];

const weekdaysOf = (s: State) => (s.weekdays.length || !s.startDate ? s.weekdays : [weekdayOf(s.startDate)]);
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

type Props = { id?: string; day: ShowDay };

export function EventFormPage(props: Props) {
  return <EventForm key={useSearchParams().toString()} {...props} />;
}

function EventForm({ id, day }: Props) {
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
  const lastStartDate = useRef('');
  const chosenTimes = useRef<Pick<State, 'startTime' | 'endTime'>>(null);

  useEffect(() => {
    if (!tz) return;
    if (!id) {
      setState({ title: '', ...newEventTimes({ date, start, end, today: todayIn(tz) }), repeat: 'once', weekdays: [], repeatUntil: '', color: null, location: '', notes: '', link: '' });
      return;
    }
    let live = true;
    supabase.from('events').select('*').eq('id', id).single().then(({ data, error }) => {
      if (!live) return;
      if (error || !data) return setError(error?.message ?? 'Not found');
      const start = utcToZoned(new Date(data.starts_at), tz);
      const end = utcToZoned(new Date(new Date(data.starts_at).getTime() + data.duration_minutes * 60_000), tz);
      const repeats = weeklyIn(data, tz);
      elsewhere.current = data.timezone !== tz;
      const loaded: State = {
        title: data.title, startDate: start.date, startTime: start.time, endDate: end.date, endTime: end.time, multiDay: end.date !== start.date,
        repeat: data.repeat as State['repeat'], weekdays: repeats.weekdays, repeatUntil: repeats.until ?? '',
        color: data.color, location: data.location ?? '', notes: data.notes ?? '', link: data.link ?? '',
      };
      editsOf.current = trackEdits(rowOf(loaded, zonedToUtc(start.date, start.time, tz), zonedToUtc(end.date, end.time, tz), tz));
      setState(loaded);
    });
    return () => void (live = false);
  }, [id, tz, date, start, end, setError]);

  if (!state || !tz) return error ? <div className="page"><p className="error">{error}</p></div> : <Squiggle />;
  const set = (patch: Partial<State>) => (setState({ ...state, ...patch }), setDirty(true));
  const setStartDate = (startDate: string) => {
    if (isDate(state.startDate)) lastStartDate.current = state.startDate;
    set({ startDate, endDate: moveEndDate({ start: lastStartDate.current, end: state.endDate, newStart: startDate }) });
  };
  const setStartTime = (startTime: string) => {
    if (state.multiDay) {
      chosenTimes.current = null;
      return set({ startTime });
    }
    const chosen = chosenTimes.current ?? { startTime: state.startTime, endTime: state.endTime };
    const hasLength = !!chosen.startTime && chosen.startTime < chosen.endTime;
    chosenTimes.current = hasLength ? chosen : null;
    set({ startTime, endTime: startTime ? keepLength(chosen.startTime, chosen.endTime, startTime) : state.endTime });
  };
  const setEndTime = (endTime: string) => {
    chosenTimes.current = null;
    set({ endTime });
  };
  const visible = (f: Optional) => !!state[f] || shown.includes(f);
  const setOptional = (patch: Partial<Pick<State, Optional>>) => {
    setShown((fields) => [...new Set([...fields, ...OPTIONAL.map(([f]) => f).filter((f) => f in patch)])]);
    set(patch);
  };

  const endDate = state.multiDay ? state.endDate : state.startDate;
  const startsAt = state.startDate && state.startTime ? zonedToUtc(state.startDate, state.startTime, tz) : null;
  const endsAt = endDate && state.endTime ? zonedToUtc(endDate, state.endTime, tz) : null;
  const badEnd = !!error && !!startsAt && !!endsAt && endsAt <= startsAt;
  const weekdays = weekdaysOf(state);
  const neverHappens = state.repeat === 'weekly' && !!state.startDate && !!state.repeatUntil && !happensBy(state.startDate, weekdays, state.repeatUntil);
  const badUntil = !!error && neverHappens;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!state || !tz) return;
    if (!state.title.trim()) return fail('Give the event a title.');
    if (!startsAt || !endsAt) return fail('Choose a date and time.');
    if (endsAt <= startsAt) return fail('The end must be after the start.');
    if (neverHappens) return fail('This event would end before its first day. Choose a later “Until” date.');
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
      <label>{state.multiDay ? 'Start date' : state.repeat === 'weekly' ? 'Starts' : 'Date'}<input type="date" required value={state.startDate} onChange={(e) => setStartDate(e.target.value)} /></label>
      {state.multiDay && <label>End date<input type="date" required min={state.startDate} value={state.endDate} onChange={(e) => set({ endDate: e.target.value })} /></label>}
      <div className="two">
        <label>Start<input type="time" required value={state.startTime} onChange={(e) => setStartTime(e.target.value)} /></label>
        <label>End<input type="time" required aria-invalid={badEnd || undefined} aria-describedby={badEnd ? 'event-form-error' : undefined} value={state.endTime} onChange={(e) => setEndTime(e.target.value)} /></label>
      </div>
      <label className="check-line">
        <input type="checkbox" checked={state.multiDay} onChange={(e) => set({ multiDay: e.target.checked, endDate: e.target.checked && state.endDate < state.startDate ? state.startDate : state.endDate })} />
        Multiple days
      </label>
      {day(state.startDate, startsAt && endsAt && { ...rowOf(state, startsAt, endsAt, tz), id: id ?? newId })}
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
          <label>Until (optional)<input type="date" aria-invalid={badUntil || undefined} aria-describedby={badUntil ? 'event-form-error' : undefined} value={state.repeatUntil} onChange={(e) => set({ repeatUntil: e.target.value })} /></label>
        </>
      )}
      {visible('location') && <label>Location<input autoFocus={shown.includes('location')} value={state.location} onChange={(e) => setOptional({ location: e.target.value })} /></label>}
      {visible('notes') && <label>Notes<textarea autoFocus={shown.includes('notes')} rows={3} value={state.notes} onChange={(e) => setOptional({ notes: e.target.value })} /></label>}
      {visible('link') && <label>Link<input autoFocus={shown.includes('link')} inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} value={state.link} onChange={(e) => setOptional({ link: e.target.value })} /></label>}
      {visible('color') && (
        <div className="label">
          <span>Color{!state.color && <span className="muted">, yellow until you pick one</span>}</span>
          <ColorPicker autoFocus={shown.includes('color')} value={state.color} onChange={(color) => setOptional({ color })} saved={colors} onSave={saveColor} />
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
