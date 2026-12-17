import { useEffect, useState } from 'react';
import { todayIn } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { CLASS_FIELDS, ClassGrid, semesterDates, type Semester } from './classes-page';
import { isArchived } from './semesters';

export function ArchivePage() {
  const tz = useProfile()?.timezone;
  const [semesters, setSemesters] = useState<Semester[] | null>(null);
  const [version, setVersion] = useState(0);
  const [now, setNow] = useState(0);
  useEffect(() => {
    supabase.from('semesters').select(`*, classes(${CLASS_FIELDS})`).order('start_date', { ascending: false })
      .then(({ data }) => (setSemesters(data ?? []), setNow(Date.now())));
  }, [version]);
  if (!tz || !semesters) return <Squiggle />;
  const archived = semesters.filter((s) => isArchived(s, todayIn(tz)));

  async function restore(id: string) {
    await supabase.from('semesters').update({ is_archived: false }).eq('id', id);
    setVersion((v) => v + 1);
  }

  return (
    <div className="page wide">
      <Link to="/classes" className="back-link"><Icon name="left" size={18} />Classes</Link>
      <div className="page-head"><h1 className="page-title display">Past semesters</h1></div>
      {!archived.length && <div className="empty"><strong>No past semesters</strong>Semesters move here after they end.</div>}
      {archived.map((s) => (
        <section key={s.id} className="section">
          <div className="section-head semester-head">
            <Link to={`/semesters/${s.id}`} className="semester-link">
              <h2 className="section-title display">{s.name}<Icon name="right" size={18} /></h2>
              <span className="semester-dates">{semesterDates(s)}</span>
            </Link>
            {s.is_archived && s.end_date >= todayIn(tz) && <button type="button" className="btn small" onClick={() => restore(s.id)}>Unarchive</button>}
          </div>
          <ClassGrid classes={s.classes} tz={tz} now={now} />
        </section>
      ))}
    </div>
  );
}
