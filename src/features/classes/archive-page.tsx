import { useEffect, useState } from 'react';
import type { Tables } from '../../../shared/database.types';
import { todayIn } from '../../../shared/time';
import { formatDate } from '../../lib/format';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { isArchived } from './semesters';

type Semester = Tables<'semesters'> & { classes: Pick<Tables<'classes'>, 'id' | 'name' | 'color'>[] };

export function ArchivePage() {
  const tz = useProfile()?.timezone;
  const [semesters, setSemesters] = useState<Semester[] | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    supabase.from('semesters').select('*, classes(id, name, color)').order('start_date', { ascending: false })
      .then(({ data }) => setSemesters(data ?? []));
  }, [version]);
  if (!tz || !semesters) return null;
  const archived = semesters.filter((s) => isArchived(s, todayIn(tz)));

  async function restore(id: string) {
    await supabase.from('semesters').update({ is_archived: false }).eq('id', id);
    setVersion((v) => v + 1);
  }

  return (
    <div>
      <h2>Archive</h2>
      {!archived.length && <p className="muted">Nothing archived yet.</p>}
      {archived.map((s) => (
        <section key={s.id} className="card">
          <div className="cal-bar">
            <strong><Link to={`/semesters/${s.id}`}>{s.name}</Link></strong>
            <span className="muted">{formatDate(s.start_date)} – {formatDate(s.end_date)}</span>
            <span className="spacer" />
            {s.is_archived && s.end_date >= todayIn(tz) && <button type="button" className="link" onClick={() => restore(s.id)}>Unarchive</button>}
          </div>
          <ul className="plain">
            {s.classes.map((c) => (
              <li key={c.id}><span className="color-dot" style={{ background: c.color }} /><Link to={`/classes/${c.id}`}>{c.name}</Link></li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
