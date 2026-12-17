import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { todayIn, utcToZoned } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Menu } from '../../components/menu';
import { Squiggle } from '../../components/squiggle';
import { useDataChanged } from '../../lib/data-events';
import { formatDate } from '../../lib/format';
import { Link, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { dayLabel, localDue, meetingLabel, nextMeeting, splitName } from './class-info';
import { newClassFromSyllabus } from './class-form-page';
import { isArchived } from './semesters';

/** Class columns for a notebook card; shared by the Classes, semester and archive pages. */
export const CLASS_FIELDS =
  'id, name, color, teacher, location, start_date, end_date, class_patterns(kind, weekdays, start_time, location), coursework(id, title, kind, due_at, is_completed)';
type ClassSummary = Pick<Tables<'classes'>, 'id' | 'name' | 'color' | 'teacher' | 'location' | 'start_date' | 'end_date'> & {
  class_patterns: Pick<Tables<'class_patterns'>, 'kind' | 'weekdays' | 'start_time' | 'location'>[];
  coursework: Pick<Tables<'coursework'>, 'id' | 'title' | 'kind' | 'due_at' | 'is_completed'>[];
};
export type Semester = Tables<'semesters'> & { classes: ClassSummary[] };

export const ARCHIVE_CONFIRM = 'Archive this semester? Its classes move to Past semesters and stay on the calendar.';

/** "Sep 2 – Dec 18, 2026"; "Dec 1, 2026 – Apr 30, 2027" when the years differ. */
export const semesterDates = (s: Pick<Tables<'semesters'>, 'start_date' | 'end_date'>) =>
  `${formatDate(s.start_date, { month: 'short', day: 'numeric', ...(s.start_date.slice(0, 4) !== s.end_date.slice(0, 4) && { year: 'numeric' }) })} – ${formatDate(s.end_date, { month: 'short', day: 'numeric', year: 'numeric' })}`;

export const SEMESTER_DATES_ERROR = 'The end date has to be on or after the start date.';
/** Never show raw database text; say what to do next. */
export const SEMESTER_SAVE_ERROR = 'Couldn’t save the semester. Check your connection and try again.';

/** One notebook per class: its next meeting and the next three things due. */
function Notebook({ c, tz, now }: { c: ClassSummary; tz: string; now: number }) {
  const local = utcToZoned(new Date(now), tz);
  const { code, title } = splitName(c.name);
  const next = nextMeeting(c, local);
  const open = c.coursework.filter((w) => !w.is_completed).sort((a, b) => a.due_at.localeCompare(b.due_at));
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

export function ClassesPage() {
  const tz = useProfile()?.timezone;
  const picked = useSearchParams().get('semester');
  const [semesters, setSemesters] = useState<Semester[] | null>(null);
  const [now, setNow] = useState(0); // when the classes were loaded, for "Next class" and "Overdue"
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', start: '', end: '' });
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data } = await supabase.from('semesters').select(`*, classes(${CLASS_FIELDS})`).order('start_date');
    setSemesters(data ?? []);
    setNow(Date.now());
  }, []);
  useEffect(() => void load(), [load]);
  useDataChanged(load);

  if (!tz || !semesters) return <Squiggle />;
  const today = todayIn(tz);
  const current = semesters.filter((s) => !isArchived(s, today));
  const pastCount = semesters.length - current.length;
  // The tab in the URL, else the semester under way, else the next one.
  const selected = current.find((s) => s.id === picked) ?? current.find((s) => s.start_date <= today) ?? current[0];

  async function addSemester(e: FormEvent) {
    e.preventDefault();
    if (form.end < form.start) return setError(SEMESTER_DATES_ERROR);
    const { error } = await supabase.from('semesters').insert({ name: form.name.trim(), start_date: form.start, end_date: form.end });
    if (error) return (console.error(error), setError(SEMESTER_SAVE_ERROR));
    setAdding(false);
    setError('');
    setForm({ name: '', start: '', end: '' });
    void load();
  }

  return (
    <div className="page wide classes-page">
      <div className="classes-bar">
        <h1 className="classes-bar-title display">Classes</h1>
        {(current.length > 0 || pastCount > 0) && (
          <nav className="semester-tabs" aria-label="Semesters">
            {current.map((s) => (
              <Link key={s.id} to={`/classes?semester=${s.id}`} className="semester-tab" aria-current={s === selected ? 'page' : undefined}>{s.name}</Link>
            ))}
            {pastCount > 0 && <Link to="/archive" className="semester-tab">Past</Link>}
          </nav>
        )}
        <span className="spacer" />
        <Menu label="Semester options" button={<Icon name="more" />}>
          {(close) => (
            <>
              {selected && <p className="menu-title">{selected.name}: {semesterDates(selected)}</p>}
              {selected && <Link to={`/semesters/${selected.id}`} className="menu-item"><Icon name="edit" size={18} />Edit or archive {selected.name}</Link>}
              <button type="button" className="menu-item" onClick={() => (close(), setAdding(true))}><Icon name="plus" size={18} />Add semester</button>
            </>
          )}
        </Menu>
        {selected && <Link to={`/classes/new?semester=${selected.id}`} className="btn primary small"><Icon name="plus" size={16} />New class</Link>}
      </div>

      {adding && (
        <form className="form group" onSubmit={addSemester}>
          <h2 className="group-title">New semester</h2>
          <label>Name<input required autoFocus placeholder="Spring 2027" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <div className="two">
            <label>Starts<input type="date" required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
            <label>Ends<input type="date" required min={form.start} value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="actions group-actions">
            <button type="submit" className="btn primary">Add semester</button>
            <button type="button" className="btn" onClick={() => (setAdding(false), setError(''))}>Cancel</button>
          </div>
        </form>
      )}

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
