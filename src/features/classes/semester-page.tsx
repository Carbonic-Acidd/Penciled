import { useCallback, useState, type FormEvent } from 'react';
import type { Tables } from '../../../shared/database.types';
import { FIRST_DATE, LAST_DATE } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { goneError, useCached } from '../../lib/cache';
import { notifyDataChanged } from '../../lib/data-events';
import { trackEdits } from '../../lib/edited-fields';
import { Link, navigate } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useNow } from '../../lib/use-now';
import { useProfile } from '../../lib/use-profile';
import { ARCHIVE_CONFIRM, CLASS_FIELDS, ClassGrid, SEMESTER_DATES_ERROR, SEMESTER_NAME_ERROR, SEMESTER_SAVE_ERROR, semesterDates, type Semester } from './classes-page';

type Form = { name: string; start: string; end: string };
const rowOf = (f: Form) => ({ name: f.name.trim(), start_date: f.start, end_date: f.end });
const baseOf = (form: Form) => ({ form, edits: trackEdits(rowOf(form)) });

/** One semester, current or archived: edit its name and dates, archive, bring it back or delete it, open its classes. */
export function SemesterPage({ id }: { id: string }) {
  const tz = useProfile()?.timezone;
  const [form, setForm] = useState<Form>({ name: '', start: '', end: '' });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false); // step 1 of 2: the delete box is open
  const [typed, setTyped] = useState(''); // step 2: the semester's name, typed to confirm

  const fetchSemester = useCallback(async (): Promise<Semester> => {
    const { data, error } = await supabase.from('semesters').select(`*, classes(${CLASS_FIELDS})`).eq('id', id).single();
    const message = 'Couldn’t open this semester. Go back to Classes and try again.';
    // PGRST116: no such row (deleted since): the cached copy goes too.
    if (error?.code === 'PGRST116') throw goneError(message);
    if (error) throw (console.error(error), new Error(message));
    return data;
  }, [id]);
  const now = useNow().getTime();
  const { data: semester, error: loadError } = useCached(`semester:${id}`, fetchSemester);
  const [base, setBase] = useState(() => baseOf(form));
  if (semester && (semester.name !== base.form.name || semester.start_date !== base.form.start || semester.end_date !== base.form.end)) {
    const next = baseOf({ name: semester.name, start: semester.start_date, end: semester.end_date });
    const follow = (field: keyof Form) => (form[field] === base.form[field] ? next.form[field] : form[field]);
    setBase(next);
    setForm({ name: follow('name'), start: follow('start'), end: follow('end') });
  }

  if (loadError && !semester) return <div className="page"><p className="error">{loadError}</p></div>;
  if (!semester || !tz) return <Squiggle />;
  const archived = semester.is_archived;
  const n = semester.classes.length;

  async function update(patch: Partial<Tables<'semesters'>>, done: string) {
    setError('');
    setMessage('');
    const { error } = await supabase.from('semesters').update(patch).eq('id', id);
    if (error) return (console.error(error), setError(SEMESTER_SAVE_ERROR));
    setMessage(done);
    notifyDataChanged(); // Classes and Archived show it too
  }

  async function remove() {
    if (typed.trim() !== semester!.name.trim()) return;
    setError('');
    // Read the syllabus paths first: the delete cascades to the classes, their meetings, coursework and review items.
    const { data: files, error: readError } = await supabase.from('classes').select('syllabus_path').eq('semester_id', id);
    if (readError) return (console.error(readError), setError('Couldn’t delete the semester. Check your connection and try again.'));
    const { error } = await supabase.from('semesters').delete().eq('id', id);
    if (error) return (console.error(error), setError('Couldn’t delete the semester. Check your connection and try again.'));
    const paths = (files ?? []).flatMap((f) => f.syllabus_path ?? []);
    // After the rows are gone, so a failed storage call can only leave an orphan file, never a class without its PDF.
    if (paths.length) await supabase.storage.from('syllabi').remove(paths);
    notifyDataChanged();
    navigate('/classes');
  }

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return (setMessage(''), setError(SEMESTER_NAME_ERROR));
    if (form.end < form.start) return (setMessage(''), setError(SEMESTER_DATES_ERROR));
    const changes = base.edits(rowOf(form), ['start_date', 'end_date']);
    if (!Object.keys(changes).length) return (setError(''), setMessage('Saved.'));
    void update(changes, 'Saved.');
  };

  return (
    <div className="page">
      <Link to={archived ? '/archive' : `/classes?semester=${semester.id}`} className="back-link">
        <Icon name="left" size={18} />{archived ? 'Archived' : 'Classes'}
      </Link>
      <div className="page-head"><h1 className="page-title display">{semester.name}</h1></div>
      <p className="page-sub">{semesterDates(semester)}{archived && ', archived'}</p>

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
            <label>Starts<input type="date" min={FIRST_DATE} max={LAST_DATE} required value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} /></label>
            <label>Ends<input type="date" max={LAST_DATE} required min={form.start} value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} /></label>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          {message && <p role="status" className="form-status">{message}</p>}
          <div className="actions group-actions">
            <button type="submit" className="btn primary">Save</button>
            <span className="spacer" />
            {archived
              ? <button type="button" className="btn" onClick={() => update({ is_archived: false }, 'Moved back to Classes.')}><Icon name="archive" size={18} />Unarchive</button>
              : <button type="button" className="btn" onClick={() => confirm(ARCHIVE_CONFIRM) && update({ is_archived: true }, 'Archived.')}><Icon name="archive" size={18} />Archive</button>}
          </div>
        </form>
        {/* Delete takes two steps: open this box (which says what goes), then type the semester's name. */}
        <div className="danger-zone">
          {!deleting ? (
            <button type="button" className="text-button danger" onClick={() => setDeleting(true)}><Icon name="eraser" size={18} />Delete semester</button>
          ) : (
            <form className="form delete-box" aria-labelledby="delete-semester-title" onSubmit={(e) => (e.preventDefault(), void remove())}>
              <strong id="delete-semester-title">Delete {semester.name} forever?</strong>
              <p>
                {n === 0 ? 'It has no classes.' : `This also deletes ${n === 1 ? 'its class' : `its ${n} classes`}, with their coursework and syllabi, from the calendar.`}
                {' '}This can’t be undone. To keep them, archive the semester instead.
              </p>
              <label>Type “{semester.name}” to confirm<input value={typed} autoFocus autoComplete="off" onChange={(e) => setTyped(e.target.value)} /></label>
              <div className="actions">
                <button type="submit" className="btn danger" disabled={typed.trim() !== semester.name.trim()}><Icon name="eraser" size={18} />Delete forever</button>
                <button type="button" className="btn" onClick={() => (setDeleting(false), setTyped(''))}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
}
