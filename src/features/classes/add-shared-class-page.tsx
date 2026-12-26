import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { pickSemester, sameClassName, unpackClass, type SharedClass } from '../../../shared/class-share';
import { COURSEWORK_LABELS } from '../../../shared/coursework';
import { todayIn, utcToZoned } from '../../../shared/time';
import { Field } from '../../components/field';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { notifyDataChanged } from '../../lib/data-events';
import { formatDate, formatTime } from '../../lib/format';
import { OFFLINE_EDIT, useOnline } from '../../lib/online';
import { Link, navigate } from '../../lib/router';
import { useProfile } from '../../lib/use-profile';
import { unusedColor } from './class-form-page';
import { patternLabel, splitName } from './class-info';
import { semesterDates } from './classes-page';
import { addSharedClass, loadSemesters } from './shared-class-db';

function onHashChange(callback: () => void) {
  window.addEventListener('hashchange', callback);
  window.addEventListener('popstate', callback);
  return () => {
    window.removeEventListener('hashchange', callback);
    window.removeEventListener('popstate', callback);
  };
}

export function AddSharedClassPage() {
  const data = useSyncExternalStore(onHashChange, () => location.hash.slice(1));
  return <SharedLink key={data} data={data} />;
}

type Loaded =
  | { kind: 'loading' | 'broken' | 'failed' }
  | { kind: 'ready'; shared: SharedClass; semesters: Awaited<ReturnType<typeof loadSemesters>>; openedAt: number };

function SharedLink({ data }: { data: string }) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  useEffect(() => {
    let live = true;
    void (async () => {
      const shared = await unpackClass(data);
      if (!shared) return live && setLoaded({ kind: 'broken' });
      try {
        const semesters = await loadSemesters();
        if (live) setLoaded({ kind: 'ready', shared, semesters, openedAt: Date.now() });
      } catch (error) {
        console.error(error);
        if (live) setLoaded({ kind: 'failed' });
      }
    })();
    return () => void (live = false);
  }, [data]);

  if (loaded.kind === 'loading') return <Squiggle />;
  if (loaded.kind === 'ready') return <Preview {...loaded} />;
  return (
    <div className="page">
      <div className="empty">
        <strong>{loaded.kind === 'broken' ? 'This class link doesn’t work. Ask for a new one.' : 'Couldn’t open this class. Check your connection and reload.'}</strong>
        <Link to="/classes">Go to Classes</Link>
      </div>
    </div>
  );
}

function Preview({ shared, semesters, openedAt }: Omit<Extract<Loaded, { kind: 'ready' }>, 'kind'>) {
  const tz = useProfile()?.timezone;
  const online = useOnline();
  const [ids] = useState(() => ({
    semester: crypto.randomUUID(),
    cls: crypto.randomUUID(),
    patterns: shared.patterns.map(() => crypto.randomUUID()),
    coursework: shared.coursework.map(() => crypto.randomUUID()),
  }));
  const current = semesters.filter((s) => !s.is_archived);
  const overlapping = pickSemester(current, shared);
  const [semesterId, setSemesterId] = useState(overlapping ?? ids.semester);
  const [picked, setPicked] = useState<ReadonlySet<number>>(
    () => new Set(shared.coursework.flatMap((w, i) => (Date.parse(w.dueAt) < openedAt ? [] : [i]))),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const adding = useRef(false);
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  if (!tz) return <Squiggle />;

  const semester = current.find((s) => s.id === semesterId);
  const twin = semester?.classes.find((c) => sameClassName(c.name, shared.name));
  const { code, title } = splitName(shared.name);
  const meetings = shared.patterns.filter((p) => p.kind === 'meeting');
  const officeHours = shared.patterns.filter((p) => p.kind === 'office_hours');
  const newSemester = `${shared.semester.name}, ${semesterDates({ start_date: shared.semester.startDate, end_date: shared.semester.endDate })}`;
  const count = shared.coursework.length;
  const pastCount = shared.coursework.filter((w) => Date.parse(w.dueAt) < openedAt).length;

  const thisYear = todayIn(tz, new Date(openedAt)).slice(0, 4);
  const dueLabel = (start: Date) => {
    const { date } = utcToZoned(start, tz);
    const year = date.slice(0, 4) !== thisYear && { year: 'numeric' as const };
    return `${formatDate(date, { weekday: 'short', month: 'short', day: 'numeric', ...year })}, ${formatTime(start, tz)}`;
  };

  function toggle(index: number) {
    const next = new Set(picked);
    if (!next.delete(index)) next.add(index);
    setPicked(next);
  }

  async function add() {
    if (adding.current) return;
    adding.current = true;
    setBusy(true);
    setError('');
    try {
      const color = unusedColor(semester?.classes ?? [], semesterId);
      await addSharedClass({ shared, semesterId, newSemester: !semester, color, ids, picked });
    } catch (err) {
      console.error(err);
      adding.current = false;
      setBusy(false);
      return setError('Couldn’t add the class. Check your connection and try again.');
    }
    notifyDataChanged();
    if (open.current) navigate(`/classes/${ids.cls}`, true);
  }

  return (
    <div className="page shared-class">
      <Link to="/classes" className="back-link"><Icon name="left" size={18} />Classes</Link>
      <p className="shared-eyebrow">A class shared with you</p>
      <h1 className="class-title display">
        {code && <span className="class-code">{code} </span>}
        {title}
      </h1>
      <div className="shared-fields">
        <Field label="Meets">{meetings.length > 0 && meetings.map((p, i) => <span key={i} className="line">{patternLabel(p)}{p.location && p.location !== shared.location && <span className="muted">, {p.location}</span>}</span>)}</Field>
        <Field label="Location">{shared.location}</Field>
        <Field label="Professor">
          {(shared.teacher || shared.teacherEmail) && (
            <>
              {shared.teacher && <span className="line">{shared.teacher}</span>}
              {shared.teacherEmail && <a className="line" href={`mailto:${shared.teacherEmail}`}>{shared.teacherEmail}</a>}
            </>
          )}
        </Field>
        <Field label="Office hours">
          {officeHours.length > 0 && officeHours.map((p, i) => <span key={i} className="line">{patternLabel(p)}{p.location && <span className="muted">, {p.location}</span>}</span>)}
        </Field>
        <Field label="Runs">{semesterDates({ start_date: shared.startDate, end_date: shared.endDate })}</Field>
        {!current.length && <Field label="Semester">{newSemester}</Field>}
      </div>

      <div className="form shared-add">
        {current.length > 0 && (
          <label>
            Semester
            <select value={semesterId} disabled={busy} onChange={(e) => setSemesterId(e.target.value)}>
              {!overlapping && <option value={ids.semester}>New: {newSemester}</option>}
              {current.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        {!online && <p className="offline-note" role="status">{OFFLINE_EDIT}</p>}
        {twin && !busy ? (
          <>
            <p role="status">You already have this class.</p>
            <Link to={`/classes/${twin.id}`} className="btn primary block">Open it</Link>
            <button type="button" className="btn block" disabled={!online} onClick={() => void add()}>Add a second one</button>
          </>
        ) : (
          <button type="button" className="btn primary block" disabled={busy || !online} onClick={() => void add()}>{busy ? 'Adding…' : 'Add class'}</button>
        )}
      </div>

      {count > 0 && (
        <section aria-labelledby="shared-due">
          <h2 id="shared-due" className="section-title">{count} due {count === 1 ? 'date' : 'dates'}</h2>
          {pastCount > 0 && <p className="shared-note">Past ones are left out unless you check them.</p>}
          <ul className="shared-work">
            {shared.coursework.map((w, i) => {
              const start = new Date(w.dueAt);
              const end = w.minutes ? ` – ${formatTime(new Date(start.getTime() + w.minutes * 60_000), tz)}` : '';
              return (
                <li key={i}>
                  <label>
                    <input type="checkbox" checked={picked.has(i)} disabled={busy} onChange={() => toggle(i)} />
                    <span className="work-main">
                      <span className="work-title">{w.title}</span>
                      <span className="work-meta">{COURSEWORK_LABELS[w.kind]}, {dueLabel(start)}{end}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
