import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { COURSEWORK_LABELS } from '../../../shared/coursework';
import type { Tables } from '../../../shared/database.types';
import { addDays, todayIn, utcToZoned, weekdayOf } from '../../../shared/time';
import { Field } from '../../components/field';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { catchSecondTap, Toast } from '../../components/toast';
import { caughtUp, goneError, useCached } from '../../lib/cache';
import { notifyDataChanged } from '../../lib/data-events';
import { formatDate, formatTime, formatWallTime, WEEKDAY_NAMES } from '../../lib/format';
import { wash } from '../../lib/land';
import { dayAndTime, movedWork } from '../../lib/move-work';
import { Link, navigate, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useNow } from '../../lib/use-now';
import { useProfile } from '../../lib/use-profile';
import { saveInOrder, useWaitingMarks } from '../../lib/waiting-marks';
import { splitName } from './class-info';
import { semesterDates } from './classes-page';
import { CourseworkSheet } from './coursework-sheet';
import { glide } from './glide';
import { SyllabusUpload } from './syllabus-upload';

type ClassRow = Tables<'classes'> & { class_patterns: Tables<'class_patterns'>[] };
type Work = Tables<'coursework'>;
type Due = Pick<Work, 'due_at' | 'duration_minutes' | 'is_edited'>;
type ClassData = { cls: ClassRow; coursework: Work[] };
/** Class pages saved on the device for offline: plenty for a semester or two. */
const SAVED_CLASSES = 20;

const days = (p: Tables<'class_patterns'>) => p.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', ');
const hours = (p: Tables<'class_patterns'>) => `${formatWallTime(p.start_time)} – ${formatWallTime(p.end_time)}`;

/** To do in time order under Overdue / This week / Next week / Later (weeks start Sunday); done work most recent first. */
function groupWork(work: Work[], showDone: boolean, tz: string, now: number): { title: string; items: Work[] }[] {
  if (showDone) return [{ title: '', items: work.filter((w) => w.is_completed).reverse() }].filter((g) => g.items.length);
  const today = todayIn(tz, new Date(now));
  const endOfWeek = addDays(today, 6 - weekdayOf(today));
  const groups = [
    { title: 'Overdue', items: [] as Work[] },
    { title: 'This week', items: [] as Work[] },
    { title: 'Next week', items: [] as Work[] },
    { title: 'Later', items: [] as Work[] },
  ];
  for (const w of work) {
    if (w.is_completed) continue;
    const date = utcToZoned(new Date(w.due_at), tz).date;
    const i = new Date(w.due_at).getTime() < now ? 0 : date <= endOfWeek ? 1 : date <= addDays(endOfWeek, 7) ? 2 : 3;
    groups[i].items.push(w);
  }
  return groups.filter((g) => g.items.length);
}

/** "Tuesday 6 – 8pm" for exams and quizzes with a length, else "Thursday, due 11:59pm"; then progress. */
function workMeta(w: Work, tz: string): string {
  const start = new Date(w.due_at);
  const day = formatDate(utcToZoned(start, tz).date, { weekday: 'long' });
  const when = w.duration_minutes
    ? `${day} ${formatTime(start, tz)} – ${formatTime(new Date(start.getTime() + w.duration_minutes * 60_000), tz)}`
    : `${day}, due ${formatTime(start, tz)}`;
  return w.kind === 'project' && w.progress != null ? `${when}. ${w.progress}% done` : when;
}

export function ClassPage({ id }: { id: string }) {
  const tz = useProfile()?.timezone;
  // In the URL, so Back from a coursework item returns to the same list.
  const showDone = useSearchParams().get('show') === 'done';
  const setShowDone = (done: boolean) => navigate(`/classes/${id}${done ? '?show=done' : ''}`, true);
  const [openId, setOpenId] = useState<string | null>(null); // the coursework shown in a sheet
  const [placed, setPlaced] = useState<ReadonlyMap<string, Due>>(new Map());
  const latest = useRef(new Map<string, Due>());
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  // Phones only: the details start folded so the coursework is on screen; on wide screens they always show (CSS).
  const [aboutOpen, setAboutOpen] = useState(false);

  const fetchClass = useCallback(async (): Promise<ClassData> => {
    const [c, w] = await Promise.all([
      supabase.from('classes').select('*, class_patterns(*)').eq('id', id).single(),
      supabase.from('coursework').select('*').eq('class_id', id).order('due_at').order('id'),
    ]);
    const message = 'Couldn’t open this class. Go back to Classes and try again.';
    // PGRST116: no such row (deleted since): the cached copy goes too.
    if (c.error?.code === 'PGRST116') throw goneError(message);
    if (c.error || w.error) throw (console.error(c.error ?? w.error), new Error(message));
    return { cls: c.data, coursework: w.data };
  }, [id]);
  const now = useNow().getTime();
  const { data, error, reload } = useCached(`class:${id}`, fetchClass, { keep: SAVED_CLASSES });
  const cls = data?.cls;
  const waiting = useWaitingMarks();
  const coursework = (data?.coursework ?? []).map((w) => ({ ...w, ...placed.get(w.id), is_completed: waiting.get(`coursework:${w.id}`)?.done ?? w.is_completed }))
    .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at) || a.id.localeCompare(b.id));
  // The syllabus link is signed for an hour, so it's asked for each visit rather than cached.
  const syllabusPath = cls?.syllabus_path;
  const [syllabusUrl, setSyllabusUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!syllabusPath) return setSyllabusUrl(null);
    let live = true;
    void supabase.storage.from('syllabi').createSignedUrl(syllabusPath, 3600).then((signed) => live && setSyllabusUrl(signed.data?.signedUrl ?? null));
    return () => void (live = false);
  }, [syllabusPath]);

  if (error && !cls) return <div className="page"><p className="error">{error}</p></div>;
  if (!cls || !tz) return <Squiggle />;
  const { code, title } = splitName(cls.name);
  const titleHead = title.slice(0, title.lastIndexOf(' ') + 1);
  const titleEnd = title.slice(titleHead.length);
  const meetings = cls.class_patterns.filter((p) => p.kind === 'meeting');
  const officeHours = cls.class_patterns.filter((p) => p.kind === 'office_hours');
  const todoCount = coursework.filter((w) => !w.is_completed).length;
  const groups = groupWork(coursework, showDone, tz, now);
  const opened = coursework.find((w) => w.id === openId);
  const today = todayIn(tz, new Date(now));

  const settlePlace = (work: Work) => setPlaced((was) => new Map([...was].filter(([workId]) => workId !== work.id)));
  function show(work: Work, due: Due) {
    latest.current.set(work.id, due);
    const row = glide(() => setPlaced((was) => new Map(was).set(work.id, due)), work.id);
    if (!row) return;
    if (document.activeElement === document.body) row.querySelector('button')?.focus({ preventScroll: true });
    wash(row);
  }
  const isLatest = (work: Work, due: Due) => latest.current.get(work.id) === due;
  async function save(work: Work, to: Due, from: Due, failed: string): Promise<boolean> {
    setToast(null);
    show(work, to);
    const { error } = await saveInOrder(work.id, async () => supabase.from('coursework').update(to).eq('id', work.id));
    const stillShown = isLatest(work, to);
    if (error && stillShown) {
      show(work, from);
      setToast({ text: `${failed} Check your connection and try again.` });
    }
    notifyDataChanged();
    const shown = error ? from : to;
    void caughtUp().then(() => isLatest(work, shown) && settlePlace(work));
    return !error && stillShown;
  }
  async function move(work: Work, date: string) {
    const { start, minutes } = movedWork(work, cls, date, tz!);
    const from: Due = { due_at: work.due_at, duration_minutes: work.duration_minutes, is_edited: work.is_edited };
    const to: Due = { due_at: start.toISOString(), duration_minutes: minutes === undefined ? work.duration_minutes : minutes, is_edited: true };
    const sheet = document.querySelector('.modal');
    if (sheet) catchSecondTap(sheet.getBoundingClientRect());
    flushSync(() => setOpenId(null));
    if (!(await save(work, to, from, `Couldn’t move ${work.title}.`))) return;
    setToast({ text: `Moved to ${dayAndTime(start, today, tz!)}`, undo: () => void save(work, from, to, 'Couldn’t undo.') });
  }

  return (
    <div className="page wide class-page" style={{ '--c': cls.color } as CSSProperties}>
      <div className="class-bar">
        <Link to={`/classes?semester=${cls.semester_id}`} className="back-link"><Icon name="left" size={18} />Classes</Link>
      </div>

      <div className="class-layout">
        <aside className="class-about" aria-label="About this class">
          {/* Edit rides on the name's last word, so it follows the name however it wraps; the heading is named without it. */}
          <h1 className="class-title display" aria-label={code ? `${code} ${title}` : title}>
            {code && <span className="class-code">{code} </span>}
            {titleHead}
            <span className="class-title-end">
              {titleEnd}
              <Link to={`/classes/${cls.id}/edit`} className="icon-button" aria-label="Edit class"><Icon name="edit" /></Link>
            </span>
          </h1>
          <button type="button" className="about-toggle" aria-expanded={aboutOpen} aria-controls="class-details" onClick={() => setAboutOpen(!aboutOpen)}>
            {/* Folded, the meeting times (or the room) stand in for the details. With neither, or open, the label moves left. */}
            {!aboutOpen && (meetings.length > 0 || cls.location) && (
              <span className="about-summary">{meetings.length ? meetings.map((p) => `${days(p)} ${hours(p)}`).join('; ') : cls.location}</span>
            )}
            <span className="about-toggle-label">{aboutOpen ? 'Hide details' : 'Details'}<Icon name="right" size={18} /></span>
          </button>
          <div id="class-details" className="class-details">
            <Field label="Meets">
              {meetings.length > 0 && meetings.map((p) => <span key={p.id} className="line">{days(p)} {hours(p)}</span>)}
            </Field>
            <Field label="Location">{cls.location}</Field>
            <Field label="Professor">
              {(cls.teacher || cls.teacher_email) && (
                <>
                  {cls.teacher && <span className="line">{cls.teacher}</span>}
                  {cls.teacher_email && <a className="line" href={`mailto:${cls.teacher_email}`}>{cls.teacher_email}</a>}
                </>
              )}
            </Field>
            <Field label="Office hours">
              {officeHours.length > 0 && officeHours.map((p) => (
                <span key={p.id} className="line">{days(p)} {hours(p)}{p.location && <span className="muted">, {p.location}</span>}</span>
              ))}
            </Field>
            <Field label="Runs">{semesterDates(cls)}</Field>
            <div className="field syllabus-field">
              <span className="field-label">Syllabus</span>
              <span className="field-value">
                {syllabusUrl && (
                  <a href={syllabusUrl} target="_blank" rel="noreferrer" className="syllabus-link">{cls.syllabus_path!.split('/').pop()}</a>
                )}
                <SyllabusUpload classId={cls.id} current={cls.syllabus_path} onUploaded={reload} />
              </span>
            </div>
          </div>
        </aside>

        <section className="class-work" aria-label="Coursework">
          <div className="work-head">
            <div className="work-tabs" role="group" aria-label="Show coursework">
              <button type="button" className="work-tab" aria-pressed={!showDone} onClick={() => setShowDone(false)}>To do <span className="work-count">{todoCount}</span></button>
              <button type="button" className="work-tab" aria-pressed={showDone} onClick={() => setShowDone(true)}>Done <span className="work-count">{coursework.length - todoCount}</span></button>
            </div>
            <Link to={`/coursework/new?class=${cls.id}`} className="btn primary small"><Icon name="plus" size={18} />Coursework</Link>
          </div>
          {groups.map((g) => (
            <div key={g.title} className="work-group">
              {g.title && <h2 className="work-group-title">{g.title}</h2>}
              <ul className="work-list">
                {g.items.map((w) => {
                  const local = utcToZoned(new Date(w.due_at), tz);
                  const overdue = g.title === 'Overdue';
                  return (
                    <li key={w.id} data-item-id={w.id} className={w.is_completed ? 'done' : undefined}>
                      <button type="button" className="work-row" onClick={() => setOpenId(w.id)}>
                        <span className="work-date" aria-hidden>
                          <span className="work-month">{formatDate(local.date, { month: 'short' })}</span>
                          <span className="work-day">{Number(local.date.slice(8))}</span>
                        </span>
                        <span className="work-main">
                          <span className="work-title">{w.title}</span>
                          <span className="work-meta">
                            {overdue && <span className="overdue">Overdue. </span>}
                            {w.is_completed ? `Done. Was due ${formatDate(local.date, { month: 'short', day: 'numeric', ...(local.date.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) })}` : workMeta(w, tz)}
                          </span>
                        </span>
                        <span className={`work-kind kind-${w.kind}`}>{COURSEWORK_LABELS[w.kind] ?? w.kind}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {opened && <CourseworkSheet work={opened} color={cls.color} tz={tz} onMove={(date) => void move(opened, date)} onClose={() => setOpenId(null)} />}
          {toast && <Toast onClose={closeToast} undo={toast.undo}><span>{toast.text}</span></Toast>}
          {!groups.length && <p className="work-empty">{showDone ? 'Nothing done yet.' : 'Nothing to do for this class.'}</p>}
        </section>
      </div>
    </div>
  );
}
