import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { todayIn } from '../../../shared/time';
import { formatDate } from '../../lib/format';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { isArchived } from './semesters';

type Semester = Tables<'semesters'> & { classes: Pick<Tables<'classes'>, 'id' | 'name' | 'color' | 'teacher'>[] };

/** One semester, current or archived: edit its name and dates, archive or bring it back, open its classes. */
export function SemesterPage({ id }: { id: string }) {
  const tz = useProfile()?.timezone;
  const [semester, setSemester] = useState<Semester | null>(null);
  const [form, setForm] = useState({ name: '', start: '', end: '' });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('semesters').select('*, classes(id, name, color, teacher)').eq('id', id).single();
    if (error) return setError(error.message);
    setSemester(data);
    setForm({ name: data.name, start: data.start_date, end: data.end_date });
  }, [id]);
  useEffect(() => void load(), [load]);

  if (error && !semester) return <p className="error">{error}</p>;
  if (!semester || !tz) return null;
  const today = todayIn(tz);
  const archived = isArchived(semester, today);

  async function update(patch: Partial<Tables<'semesters'>>, done: string) {
    setError('');
    setMessage('');
    const { error } = await supabase.from('semesters').update(patch).eq('id', id);
    if (error) return setError(error.message);
    setMessage(done);
    void load();
  }

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (form.end < form.start) return setError('The end date is before the start date.');
    void update({ name: form.name.trim(), start_date: form.start, end_date: form.end }, 'Saved.');
  };

  return (
    <div>
      <div className="cal-bar">
        <h2 className="cal-title">{semester.name}</h2>
        <span className="spacer" />
        <Link to={archived ? '/archive' : '/classes'}>{archived ? 'Archive' : 'Classes'}</Link>
      </div>
      <p className="muted">
        {formatDate(semester.start_date)} – {formatDate(semester.end_date)}
        {archived && (semester.is_archived ? ' · Archived' : ' · Archived because it has ended')}
      </p>
      <section className="card">
        <div className="cal-bar">
          <h3>Classes</h3>
          <span className="spacer" />
          <Link to={`/classes/new?semester=${semester.id}`}>+ Class</Link>
        </div>
        <ul className="plain">
          {semester.classes.map((c) => (
            <li key={c.id}>
              <span className="color-dot" style={{ background: c.color }} />
              <Link to={`/classes/${c.id}`}>{c.name}</Link>
              {c.teacher && <span className="muted"> · {c.teacher}</span>}
            </li>
          ))}
          {!semester.classes.length && <li className="muted">No classes yet.</li>}
        </ul>
      </section>
      <form className="form card" onSubmit={save}>
        <h3>Edit semester</h3>
        <label>Semester name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <div className="row">
          <label>Starts<input type="date" required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
          <label>Ends<input type="date" required value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
        </div>
        {error && <p className="error">{error}</p>}
        {message && <p role="status">{message}</p>}
        <div className="actions">
          <button type="submit">Save</button>
          {!archived && <button type="button" onClick={() => confirm('Archive this semester? Its classes move to the Archive page but stay on the calendar.') && update({ is_archived: true }, 'Archived.')}>Archive now</button>}
          {semester.is_archived && <button type="button" onClick={() => update({ is_archived: false }, semester.end_date < today ? 'Unarchived, but it has ended, so it stays in the Archive. Move the end date later to bring it back.' : 'Moved back to Classes.')}>Unarchive</button>}
        </div>
        {archived && !semester.is_archived && <p className="muted">To move it back to Classes, set the end date to today or later.</p>}
      </form>
    </div>
  );
}
