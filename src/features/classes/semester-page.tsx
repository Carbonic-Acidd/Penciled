import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { todayIn } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { ARCHIVE_CONFIRM, CLASS_FIELDS, ClassGrid, SEMESTER_DATES_ERROR, SEMESTER_SAVE_ERROR, semesterDates, type Semester } from './classes-page';
import { isArchived } from './semesters';

/** One semester, current or archived: edit its name and dates, archive or bring it back, open its classes. */
export function SemesterPage({ id }: { id: string }) {
  const tz = useProfile()?.timezone;
  const [form, setForm] = useState({ name: '', start: '', end: '' });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [semester, setSemester] = useState<Semester | null>(null);
  const [now, setNow] = useState(0);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('semesters').select(`*, classes(${CLASS_FIELDS})`).eq('id', id).single();
    if (error) return (console.error(error), setError('Couldn’t open this semester. Go back to Classes and try again.'));
    setSemester(data);
    setNow(Date.now());
    setForm({ name: data.name, start: data.start_date, end: data.end_date });
  }, [id]);
  useEffect(() => void load(), [load]);

  if (error && !semester) return <div className="page"><p className="error">{error}</p></div>;
  if (!semester || !tz) return <Squiggle />;
  const today = todayIn(tz);
  const archived = isArchived(semester, today);

  async function update(patch: Partial<Tables<'semesters'>>, done: string) {
    setError('');
    setMessage('');
    const { error } = await supabase.from('semesters').update(patch).eq('id', id);
    if (error) return (console.error(error), setError(SEMESTER_SAVE_ERROR));
    setMessage(done);
    void load();
  }

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (form.end < form.start) return (setMessage(''), setError(SEMESTER_DATES_ERROR));
    void update({ name: form.name.trim(), start_date: form.start, end_date: form.end }, 'Saved.');
  };

  return (
    <div className="page">
      <Link to={archived ? '/archive' : `/classes?semester=${semester.id}`} className="back-link">
        <Icon name="left" size={18} />{archived ? 'Past semesters' : 'Classes'}
      </Link>
      <div className="page-head"><h1 className="page-title display">{semester.name}</h1></div>
      <p className="page-sub">
        {semesterDates(semester)}
        {archived && (semester.is_archived ? ', archived' : ', archived because it has ended')}
      </p>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Classes</h2>
          <span className="spacer" />
          <Link to={`/classes/new?semester=${semester.id}`} className="btn small"><Icon name="plus" size={16} />Class</Link>
        </div>
        <ClassGrid classes={semester.classes} tz={tz} now={now} />
      </section>

      <section className="section">
        <div className="section-head"><h2 className="section-title">Edit semester</h2></div>
        <form className="form group" onSubmit={save}>
          <label>Name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <div className="two">
            <label>Starts<input type="date" required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
            <label>Ends<input type="date" required min={form.start} value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          {message && <p role="status" className="form-status">{message}</p>}
          <div className="actions group-actions">
            <button type="submit" className="btn primary">Save</button>
            <span className="spacer" />
            {!archived && <button type="button" className="btn" onClick={() => confirm(ARCHIVE_CONFIRM) && update({ is_archived: true }, 'Archived.')}>Archive now</button>}
            {semester.is_archived && <button type="button" className="btn" onClick={() => update({ is_archived: false }, semester.end_date < today ? 'Unarchived, but it has ended, so it stays in Past semesters. Move the end date later to bring it back.' : 'Moved back to Classes.')}>Unarchive</button>}
          </div>
          {archived && !semester.is_archived && <p className="muted small">To move it back to Classes, set the end date to today or later.</p>}
        </form>
      </section>
    </div>
  );
}
