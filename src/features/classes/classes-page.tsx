import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { todayIn, utcToZoned } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Menu } from '../../components/menu';
import { Squiggle } from '../../components/squiggle';
import { useCached } from '../../lib/cache';
import { notifyDataChanged } from '../../lib/data-events';
import { formatDate } from '../../lib/format';
import { Link, navigate, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useNow } from '../../lib/use-now';
import { useProfile } from '../../lib/use-profile';
import { useWaitingMarks } from '../../lib/waiting-marks';
import { dayLabel, localDue, meetingLabel, nextMeeting, splitName } from './class-info';
import { newClassFromSyllabus } from './class-form-page';
import { draftOf, nextTerm, rename, setDate } from './next-term';

/** Class columns for a notebook card; shared by the Classes, semester and archive pages. */
export const CLASS_FIELDS =
  'id, name, color, teacher, location, start_date, end_date, class_patterns(kind, weekdays, start_time, location), coursework(id, title, kind, due_at, is_completed)';
type ClassSummary = Pick<Tables<'classes'>, 'id' | 'name' | 'color' | 'teacher' | 'location' | 'start_date' | 'end_date'> & {
  class_patterns: Pick<Tables<'class_patterns'>, 'kind' | 'weekdays' | 'start_time' | 'location'>[];
  coursework: Pick<Tables<'coursework'>, 'id' | 'title' | 'kind' | 'due_at' | 'is_completed'>[];
};
export type Semester = Tables<'semesters'> & { classes: ClassSummary[] };

export const ARCHIVE_CONFIRM = 'Archive this semester? Its tab moves to Archived and its classes stay on the calendar.';

/** ["Sep 2", "Dec 18, 2026"]; ["Dec 1, 2026", "Apr 30, 2027"] when the years differ. */
const semesterDateHalves = (s: Pick<Tables<'semesters'>, 'start_date' | 'end_date'>) => [
  formatDate(s.start_date, { month: 'short', day: 'numeric', ...(s.start_date.slice(0, 4) !== s.end_date.slice(0, 4) && { year: 'numeric' }) }),
  formatDate(s.end_date, { month: 'short', day: 'numeric', year: 'numeric' }),
] as const;

/** "Sep 2 – Dec 18, 2026"; "Dec 1, 2026 – Apr 30, 2027" when the years differ. */
export const semesterDates = (s: Pick<Tables<'semesters'>, 'start_date' | 'end_date'>) => semesterDateHalves(s).join(' – ');

export const SEMESTER_NAME_ERROR = 'Give the semester a name.';
export const SEMESTER_DATES_ERROR = 'The end date has to be on or after the start date.';
/** Never show raw database text; say what to do next. */
export const SEMESTER_SAVE_ERROR = 'Couldn’t save the semester. Check your connection and try again.';

/** One notebook per class: its next meeting and the next three things due. */
function Notebook({ c, tz, now }: { c: ClassSummary; tz: string; now: number }) {
  const local = utcToZoned(new Date(now), tz);
  const { code, title } = splitName(c.name);
  const next = nextMeeting(c, local);
  const waiting = useWaitingMarks();
  const open = c.coursework.filter((w) => !(waiting.get(`coursework:${w.id}`)?.done ?? w.is_completed)).sort((a, b) => a.due_at.localeCompare(b.due_at));
  return (
    <Link to={`/classes/${c.id}`} className="notebook" style={{ '--c': c.color } as CSSProperties}>
      <span className="notebook-spine" aria-hidden />
      <span className="notebook-body">
        <span className="notebook-name">
          {code && <span className="notebook-code">{code}</span>}
          <span className="notebook-title">{title}</span>
        </span>
        {next && (
          <span className="notebook-next">
            <span>Next class <strong>{meetingLabel(next, local.date)}</strong></span>
            {next.location && <span className="notebook-room">{next.location}</span>}
          </span>
        )}
        {open.length > 0 && (
          <span className="notebook-due">
            {open.slice(0, 3).map((w) => {
              const overdue = new Date(w.due_at).getTime() < now;
              return (
                <span key={w.id} className="notebook-due-row">
                  <span className="notebook-due-title">{w.title}</span>
                  <span className={overdue ? 'overdue' : undefined}>{overdue ? 'Overdue' : dayLabel(localDue(w.due_at, tz).date, local.date)}</span>
                </span>
              );
            })}
          </span>
        )}
        <span className="notebook-foot">
          <span>{c.teacher}</span>
          <span className="notebook-count">{open.length ? `${open.length} to do` : 'All done'}</span>
        </span>
      </span>
    </Link>
  );
}

/** The notebooks for a semester's classes, by name; with `addTo`, a last tile that adds a class from its syllabus. */
export function ClassGrid({ classes, tz, now, addTo }: { classes: ClassSummary[]; tz: string; now: number; addTo?: string }) {
  const [over, setOver] = useState(false);
  const take = (file?: File) => (setOver(false), file && addTo && newClassFromSyllabus(file, addTo));
  return (
    <div className="notebooks">
      {[...classes].sort((a, b) => a.name.localeCompare(b.name)).map((c) => <Notebook key={c.id} c={c} tz={tz} now={now} />)}
      {addTo && (
        <label
          className={`notebook-add${over ? ' over' : ''}`}
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => (e.preventDefault(), take(e.dataTransfer.files[0]))}
        >
          <span className="notebook-add-icon"><Icon name="up" size={24} /></span>
          <strong>Add a class from its syllabus</strong>
          <span>Drop the PDF here or choose it. Name, times, room, professor and color fill in.</span>
          <input type="file" className="sr-only" accept="application/pdf" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; take(f); }} />
        </label>
      )}
      {!addTo && !classes.length && <p className="muted">No classes in this semester.</p>}
    </div>
  );
}

async function fetchSemesters(): Promise<Semester[]> {
  const { data, error } = await supabase.from('semesters').select(`*, classes(${CLASS_FIELDS})`).order('start_date');
  if (error) throw error;
  return data;
}

/** Every semester with its classes, oldest first: shared by Classes and Archived, and saved on the device for offline. */
export const useSemesters = () => useCached('semesters', fetchSemesters, { keep: 1 });

function SemesterTabs({ semesters, selectedId, hasArchived }: { semesters: Semester[]; selectedId?: string; hasArchived: boolean }) {
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const strip = nav.current;
    const tab = strip?.querySelector('[aria-current]')?.getBoundingClientRect();
    if (!strip || !tab) return;
    const { left, right } = strip.getBoundingClientRect();
    strip.scrollLeft += Math.min(0, tab.left - left) || Math.max(0, tab.right - right);
  }, [selectedId]);
  return (
    <nav className="semester-tabs" aria-label="Semesters" ref={nav}>
      {semesters.map((s) => (
        <Link key={s.id} to={`/classes?semester=${s.id}`} className="semester-tab" aria-current={s.id === selectedId ? 'page' : undefined}>{s.name}</Link>
      ))}
      {hasArchived && <Link to="/archive" className="semester-tab">Archived</Link>}
    </nav>
  );
}

function NewSemesterForm({ semesters, today, onClose }: { semesters: Semester[]; today: string; onClose: () => void }) {
  const [form, setForm] = useState(() => ({ id: crypto.randomUUID(), ...draftOf(nextTerm(today, semesters)) }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const add = useRef<HTMLButtonElement>(null);
  useEffect(() => add.current?.focus(), []);
  const guessed = !(form.byHand.start && form.byHand.end);
  const describedBy = guessed ? 'semester-guess' : undefined;

  async function addSemester(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) return setError(SEMESTER_NAME_ERROR);
    if (form.end < form.start) return setError(SEMESTER_DATES_ERROR);
    setBusy(true);
    const { error } = await supabase.from('semesters').upsert({ id: form.id, name: form.name.trim(), start_date: form.start, end_date: form.end });
    setBusy(false);
    if (error) return (console.error(error), setError(SEMESTER_SAVE_ERROR));
    onClose();
    notifyDataChanged();
  }

  return (
    <form className="form group new-semester" onSubmit={addSemester}>
      <h2 className="group-title">New semester</h2>
      <label>Name<input required placeholder="Spring 2027" value={form.name} onFocus={(e) => e.target.select()} onChange={(e) => setForm({ ...form, ...rename(form, e.target.value, semesters) })} /></label>
      <div className="two">
        <label>Starts<input type="date" required aria-describedby={describedBy} value={form.start} onChange={(e) => setForm({ ...form, ...setDate(form, 'start', e.target.value) })} /></label>
        <label>Ends<input type="date" required aria-describedby={describedBy} min={form.start} value={form.end} onChange={(e) => setForm({ ...form, ...setDate(form, 'end', e.target.value) })} /></label>
      </div>
      {guessed && <p id="semester-guess" className="muted">These dates are a guess. Check your school’s calendar.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions group-actions">
        <button type="submit" ref={add} className="btn primary" disabled={busy}>Add semester</button>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

export function ClassesPage() {
  const tz = useProfile()?.timezone;
  const picked = useSearchParams().get('semester');
  const now = useNow().getTime();
  const { data: semesters, error: loadError } = useSemesters();
  const asked = useSearchParams().get('add') === 'semester';
  const [adding, setAdding] = useState(asked);
  useEffect(() => void (asked && navigate('/classes', true)), [asked]);
  const [error, setError] = useState('');

  if (loadError && !semesters) return <div className="page"><p className="error">{loadError}</p></div>;
  if (!tz || !semesters) return <Squiggle />;
  const today = todayIn(tz);
  // Every semester gets a tab, by start date, until it's archived by hand.
  const current = semesters.filter((s) => !s.is_archived);
  const archivedCount = semesters.length - current.length;
  // The tab in the URL, else the semester under way, else the next one, else the latest.
  const selected = current.find((s) => s.id === picked)
    ?? current.find((s) => s.start_date <= today && today <= s.end_date)
    ?? current.find((s) => s.start_date > today)
    ?? current[current.length - 1];
  const [start, end] = selected ? semesterDateHalves(selected) : [];

  async function archive(s: Semester) {
    if (!confirm(ARCHIVE_CONFIRM)) return;
    const { error } = await supabase.from('semesters').update({ is_archived: true }).eq('id', s.id);
    if (error) return (console.error(error), setError(SEMESTER_SAVE_ERROR));
    setError('');
    notifyDataChanged();
  }

  function closeForm() {
    setAdding(false);
  }

  return (
    <div className="page wide classes-page">
      <div className="classes-bar">
        <h1 className="classes-bar-title display">Classes</h1>
        {(current.length > 0 || archivedCount > 0) && (
          <SemesterTabs semesters={current} selectedId={selected?.id} hasArchived={archivedCount > 0} />
        )}
        {selected && (
          <Menu label={`${selected.name} options`} button={<Icon name="more" />}>
            {(close) => (
              <>
                <Link to={`/semesters/${selected.id}`} className="menu-item rich">
                  <span className="menu-icon"><Icon name="edit" size={18} /></span>
                  <span className="menu-text">Edit semester<small>Name, dates, or delete it</small></span>
                </Link>
                <button type="button" className="menu-item rich" onClick={() => (close(), void archive(selected))}>
                  <span className="menu-icon"><Icon name="archive" size={18} /></span>
                  <span className="menu-text">Archive semester<small>Hides its tab; classes stay on the calendar</small></span>
                </button>
                <hr className="menu-sep" />
                <button type="button" className="menu-item rich" onClick={() => (close(), setAdding(true))}>
                  <span className="menu-icon"><Icon name="plus" size={18} /></span>
                  <span className="menu-text">Add semester<small>A new term with its own tab</small></span>
                </button>
              </>
            )}
          </Menu>
        )}
      </div>

      {selected && (
        <div className="semester-row">
          <h2 className="sr-only">{selected.name}</h2>
          {/* Each date stays whole, so a long range breaks after the dash. */}
          <span className="semester-row-dates"><span>{start} –</span> <span>{end}</span></span>
          <Link to={`/classes/new?semester=${selected.id}`} className="btn primary small"><Icon name="plus" size={18} />New class</Link>
        </div>
      )}
      {error && !adding && <p className="error" role="alert">{error}</p>}

      {adding && <NewSemesterForm semesters={semesters} today={today} onClose={closeForm} />}

      {selected && <ClassGrid classes={selected.classes} tz={tz} now={now} addTo={selected.id} />}
      {!selected && !adding && (
        <div className="empty classes-empty">
          <strong className="display">Start with your semester</strong>
          <p>Add its name and dates, then add each class from its syllabus.</p>
          <button type="button" className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={18} />Add semester</button>
        </div>
      )}
    </div>
  );
}
