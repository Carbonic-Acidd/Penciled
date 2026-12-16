import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { todayIn } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { formatDate, formatWallTime, WEEKDAY_NAMES } from '../../lib/format';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { isArchived } from './semesters';

/** Class columns for a class list row; shared by the Classes, semester and archive pages. */
export const CLASS_FIELDS = 'id, name, color, teacher, class_patterns(kind, weekdays, start_time)';
type ClassSummary = Pick<Tables<'classes'>, 'id' | 'name' | 'color' | 'teacher'> & {
  class_patterns: Pick<Tables<'class_patterns'>, 'kind' | 'weekdays' | 'start_time'>[];
};
export type Semester = Tables<'semesters'> & { classes: ClassSummary[] };

export const ARCHIVE_CONFIRM = 'Archive this semester? Its classes move to Past semesters and stay on the calendar.';

/** "Sep 2 – Dec 18, 2026"; "Dec 1, 2026 – Apr 30, 2027" when the years differ. */
export const semesterDates = (s: Pick<Tables<'semesters'>, 'start_date' | 'end_date'>) =>
  `${formatDate(s.start_date, { month: 'short', day: 'numeric', ...(s.start_date.slice(0, 4) !== s.end_date.slice(0, 4) && { year: 'numeric' }) })} – ${formatDate(s.end_date, { month: 'short', day: 'numeric', year: 'numeric' })}`;

export const SEMESTER_DATES_ERROR = 'The end date has to be on or after the start date.';
/** Never show raw database text; say what to do next. */
export const SEMESTER_SAVE_ERROR = 'Couldn’t save the semester. Check your connection and try again.';

/** Weekly meetings as "Mon, Wed · 10:30am; Fri · 2pm". */
function meetingSummary(patterns: ClassSummary['class_patterns']): string {
  return patterns
    .filter((p) => p.kind === 'meeting')
    .sort((a, b) => (a.weekdays[0] ?? 7) - (b.weekdays[0] ?? 7))
    .map((p) => `${p.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', ')} · ${formatWallTime(p.start_time)}`)
    .join('; ');
}

export function ClassList({ classes }: { classes: ClassSummary[] }) {
  return (
    <ul className="list class-list">
      {[...classes].sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
        const meets = meetingSummary(c.class_patterns);
        return (
          <li key={c.id}>
            <Link to={`/classes/${c.id}`} className="row" style={{ '--c': c.color } as CSSProperties}>
              <span className="row-edge" />
              <span className="row-main">
                <span className="row-title">{c.name}</span>
                {meets && <span className="row-sub">{meets}</span>}
                {c.teacher && <span className="row-sub">{c.teacher}</span>}
              </span>
              <span className="row-end"><Icon name="right" size={18} /></span>
            </Link>
          </li>
        );
      })}
      {!classes.length && <li className="empty-row">No classes yet.</li>}
    </ul>
  );
}

export function ClassesPage() {
  const tz = useProfile()?.timezone;
  const [semesters, setSemesters] = useState<Semester[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', start: '', end: '' });
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data } = await supabase.from('semesters').select(`*, classes(${CLASS_FIELDS})`).order('start_date', { ascending: false });
    setSemesters(data ?? []);
  }, []);
  useEffect(() => void load(), [load]);

  if (!tz || !semesters) return <Squiggle />;
  const today = todayIn(tz);
  const current = semesters.filter((s) => !isArchived(s, today));
  const pastCount = semesters.length - current.length;

  async function addSemester(e: FormEvent) {
    e.preventDefault();
    if (form.end < form.start) return setError(SEMESTER_DATES_ERROR);
    const { error } = await supabase.from('semesters').insert({ name: form.name.trim(), start_date: form.start, end_date: form.end });
    if (error) return (console.error(error), setError(SEMESTER_SAVE_ERROR));
    setAdding(false);
    setForm({ name: '', start: '', end: '' });
    void load();
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title display">Classes</h1>
        <span className="spacer" />
        {!adding && current.length > 0 && (
          <button type="button" className="text-button" onClick={() => setAdding(true)}><Icon name="plus" size={18} />Semester</button>
        )}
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
            <button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      )}
      {current.map((s) => (
        <section key={s.id} className="section">
          <div className="section-head semester-head">
            {/* The name opens the semester page, which has Edit, Archive now and Unarchive. */}
            <Link to={`/semesters/${s.id}`} className="semester-link">
              <h2 className="section-title display">{s.name}<Icon name="right" size={18} /></h2>
              <span className="semester-dates">{semesterDates(s)}</span>
            </Link>
            <Link to={`/classes/new?semester=${s.id}`} className="btn small"><Icon name="plus" size={16} />Class</Link>
          </div>
          <ClassList classes={s.classes} />
        </section>
      ))}
      {!current.length && !adding && (
        <div className="empty classes-empty">
          <strong className="display">Start with your semester</strong>
          <p>Add its name and dates, then add each class with its meeting times.</p>
          <button type="button" className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={18} />Add semester</button>
        </div>
      )}
      {pastCount > 0 && (
        <section className="section">
          <ul className="list">
            <li>
              <Link to="/archive" className="row">
                <span className="row-main"><span className="row-title">Past semesters</span></span>
                <span className="row-end">{pastCount}</span>
                <span className="row-end"><Icon name="right" size={18} /></span>
              </Link>
            </li>
          </ul>
        </section>
      )}
    </div>
  );
}
