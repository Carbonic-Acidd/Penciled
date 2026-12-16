import { useCallback, useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { todayIn } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Menu } from '../../components/menu';
import { formatWallTime, WEEKDAY_NAMES } from '../../lib/format';
import { Link, navigate } from '../../lib/router';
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
    <ul className="list">
      {[...classes].sort((a, b) => a.name.localeCompare(b.name)).map((c) => {
        const sub = [meetingSummary(c.class_patterns), c.teacher].filter(Boolean).join(' · ');
        return (
          <li key={c.id}>
            <Link to={`/classes/${c.id}`} className="row" style={{ '--c': c.color } as CSSProperties}>
              <span className="row-edge" />
              <span className="row-main">
                <span className="row-title">{c.name}</span>
                {sub && <span className="row-sub">{sub}</span>}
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

  if (!tz || !semesters) return null;
  const today = todayIn(tz);
  const current = semesters.filter((s) => !isArchived(s, today));
  const pastCount = semesters.length - current.length;

  async function addSemester(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from('semesters').insert({ name: form.name.trim(), start_date: form.start, end_date: form.end });
    if (error) return setError(error.message);
    setAdding(false);
    setForm({ name: '', start: '', end: '' });
    void load();
  }

  async function archive(id: string) {
    if (!confirm(ARCHIVE_CONFIRM)) return;
    await supabase.from('semesters').update({ is_archived: true }).eq('id', id);
    void load();
  }

  const addButton = (
    <button type="button" className="text-button" onClick={() => setAdding(true)}><Icon name="plus" size={18} />Semester</button>
  );

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="page-title">Classes</h1>
        <span className="spacer" />
        {!adding && current.length > 0 && addButton}
      </div>
      {adding && (
        <form className="form group" onSubmit={addSemester}>
          <h2 className="group-title">New semester</h2>
          <label>Name<input required autoFocus placeholder="Spring 2027" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <div className="two">
            <label>Starts<input type="date" required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
            <label>Ends<input type="date" required value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
          </div>
          {error && <p className="error">{error}</p>}
          <div className="actions" style={{ margin: '0 0 14px' }}>
            <button type="submit" className="btn primary">Add semester</button>
            <button type="button" className="btn" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      )}
      {current.map((s) => (
        <section key={s.id} className="section">
          <div className="section-head">
            <h2 className="section-title">{s.name}</h2>
            <span className="spacer" />
            <Link to={`/classes/new?semester=${s.id}`} className="btn small"><Icon name="plus" size={16} />Class</Link>
            <Menu label="Semester options" button={<Icon name="more" />}>
              {(close) => (
                <>
                  <button type="button" className="menu-item" onClick={() => { close(); navigate(`/semesters/${s.id}`); }}>
                    Edit semester
                  </button>
                  <button type="button" className="menu-item" onClick={() => { close(); void archive(s.id); }}>
                    Archive now
                  </button>
                </>
              )}
            </Menu>
          </div>
          <ClassList classes={s.classes} />
        </section>
      ))}
      {!current.length && !adding && (
        <div className="empty">
          <strong>No current semester</strong>
          Add a semester, then add your classes to it.
          <div className="actions" style={{ justifyContent: 'center' }}>
            <button type="button" className="btn primary" onClick={() => setAdding(true)}><Icon name="plus" size={18} />Semester</button>
          </div>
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
