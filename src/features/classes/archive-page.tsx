import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { notifyDataChanged } from '../../lib/data-events';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { ClassGrid, semesterDates, useSemesters } from './classes-page';

export function ArchivePage() {
  const tz = useProfile()?.timezone;
  // `now`: when the classes were loaded, for "Next class" and "Overdue".
  const { data: semesters, at: now } = useSemesters();
  if (!tz || !semesters) return <Squiggle />;
  // Newest first.
  const archived = semesters.filter((s) => s.is_archived).reverse();

  async function restore(id: string) {
    await supabase.from('semesters').update({ is_archived: false }).eq('id', id);
    notifyDataChanged();
  }

  return (
    <div className="page wide">
      <Link to="/classes" className="back-link"><Icon name="left" size={18} />Classes</Link>
      <div className="page-head"><h1 className="page-title display">Archived</h1></div>
      {!archived.length && <div className="empty"><strong>No archived semesters</strong>Archive a semester from its … menu on Classes to move it here.</div>}
      {archived.map((s) => (
        <section key={s.id} className="section">
          <div className="section-head semester-head">
            <Link to={`/semesters/${s.id}`} className="semester-link">
              <h2 className="section-title display">{s.name}<Icon name="right" size={18} /></h2>
              <span className="semester-dates">{semesterDates(s)}</span>
            </Link>
            <button type="button" className="btn small" onClick={() => restore(s.id)}>Unarchive</button>
          </div>
          <ClassGrid classes={s.classes} tz={tz} now={now} />
        </section>
      ))}
    </div>
  );
}
