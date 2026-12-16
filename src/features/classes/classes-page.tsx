import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { todayIn } from '../../../shared/time';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { isArchived } from './semesters';

type Semester = Tables<'semesters'> & { classes: Pick<Tables<'classes'>, 'id' | 'name' | 'color' | 'teacher'>[] };

export function ClassesPage() {
  const tz = useProfile()?.timezone;
  const [semesters, setSemesters] = useState<Semester[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', start: '', end: '' });
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data } = await supabase.from('semesters').select('*, classes(id, name, color, teacher)').order('start_date', { ascending: false });
    setSemesters(data ?? []);
  }, []);
  useEffect(() => void load(), [load]);

  if (!tz || !semesters) return null;
  const today = todayIn(tz);
  const current = semesters.filter((s) => !isArchived(s, today));

  async function addSemester(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from('semesters').insert({ name: form.name.trim(), start_date: form.start, end_date: form.end });
    if (error) return setError(error.message);
    setAdding(false);
    setForm({ name: '', start: '', end: '' });
    void load();
  }

  async function archive(id: string) {
    if (!confirm('Archive this semester? Its classes move to the Archive page but stay on the calendar.')) return;
    await supabase.from('semesters').update({ is_archived: true }).eq('id', id);
    void load();
  }

  return (
    <div>
      <div className="cal-bar">
        <h2 className="cal-title">Classes</h2>
        <span className="spacer" />
        <Link to="/archive">Archive</Link>
      </div>
      {current.map((s) => (
        <section key={s.id} className="card">
          <div className="cal-bar">
            <strong><Link to={`/semesters/${s.id}`}>{s.name}</Link></strong>
            <span className="spacer" />
            <Link to={`/classes/new?semester=${s.id}`}>+ Class</Link>
            <button type="button" className="link" onClick={() => archive(s.id)}>Archive now</button>
          </div>
          <ul className="plain">
            {s.classes.map((c) => (
              <li key={c.id}>
                <span className="color-dot" style={{ background: c.color }} />
                <Link to={`/classes/${c.id}`}>{c.name}</Link>
                {c.teacher && <span className="muted"> · {c.teacher}</span>}
              </li>
            ))}
            {!s.classes.length && <li className="muted">No classes yet.</li>}
          </ul>
        </section>
      ))}
      {!current.length && <p className="muted">No current semester. Add one to start adding classes.</p>}
      {adding ? (
        <form className="form card" onSubmit={addSemester}>
          <label>Semester name<input required placeholder="Spring 2027" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <div className="row">
            <label>Starts<input type="date" required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
            <label>Ends<input type="date" required value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
          </div>
          {error && <p className="error">{error}</p>}
          <div className="actions">
            <button type="submit">Add semester</button>
            <button type="button" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setAdding(true)}>+ Semester</button>
      )}
    </div>
  );
}
