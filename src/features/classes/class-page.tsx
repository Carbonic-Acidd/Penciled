import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import type { Tables } from '../../../shared/database.types';
import { Field } from '../../components/field';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { useDataChanged } from '../../lib/data-events';
import { formatDateTime, formatWallTime, WEEKDAY_NAMES } from '../../lib/format';
import { Link, navigate, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { SyllabusUpload } from './syllabus-upload';

type ClassRow = Tables<'classes'> & { class_patterns: Tables<'class_patterns'>[] };

const patternText = (p: Tables<'class_patterns'>) =>
  `${p.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', ')} ${formatWallTime(p.start_time)}–${formatWallTime(p.end_time)}${p.location ? `, ${p.location}` : ''}`;

const SECTIONS = [
  { title: 'Assignments', kinds: ['assignment', 'project'] },
  { title: 'Exams', kinds: ['exam', 'quiz'] },
];

export function ClassPage({ id }: { id: string }) {
  const tz = useProfile()?.timezone;
  const [cls, setCls] = useState<ClassRow | null>(null);
  const [coursework, setCoursework] = useState<Tables<'coursework'>[]>([]);
  const [syllabusUrl, setSyllabusUrl] = useState<string | null>(null);
  // In the URL, so Back from a coursework item returns to the same list.
  const showDone = useSearchParams().get('show') === 'done';
  const setShowDone = (done: boolean) => navigate(`/classes/${id}${done ? '?show=done' : ''}`, true);
  const [now, setNow] = useState(0); // when coursework was loaded, for "Overdue"
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [c, w] = await Promise.all([
      supabase.from('classes').select('*, class_patterns(*)').eq('id', id).single(),
      supabase.from('coursework').select('*').eq('class_id', id).order('due_at'),
    ]);
    if (c.error) return setError(c.error.message);
    setCls(c.data);
    setCoursework(w.data ?? []);
    setNow(Date.now());
    if (c.data.syllabus_path) {
      const signed = await supabase.storage.from('syllabi').createSignedUrl(c.data.syllabus_path, 3600);
      setSyllabusUrl(signed.data?.signedUrl ?? null);
    }
  }, [id]);
  useEffect(() => void load(), [load]);
  useDataChanged(load);

  if (error) return <div className="page"><p className="error">{error}</p></div>;
  if (!cls || !tz) return <Squiggle />;
  const meetings = cls.class_patterns.filter((p) => p.kind === 'meeting');
  const officeHours = cls.class_patterns.filter((p) => p.kind === 'office_hours');
  const color = { '--c': cls.color } as CSSProperties;
  const shown = coursework.filter((w) => w.is_completed === showDone);
  if (showDone) shown.reverse(); // most recent first

  return (
    <div className="page class-page" style={color}>
      <Link to="/classes" className="back-link"><Icon name="left" size={18} />Classes</Link>
      <header className="class-card">
        <div className="page-head class-head">
          <h1 className="page-title display class-title">{cls.name}</h1>
          <Link to={`/classes/${cls.id}/edit`} className="icon-button" aria-label="Edit class"><Icon name="edit" /></Link>
        </div>
        <div className="class-details">
          <Field label="Meets">{meetings.length > 0 && meetings.map((p) => <span key={p.id} className="line">{patternText(p)}</span>)}</Field>
          <Field label="Location">{cls.location}</Field>
          <Field label="Teacher">{cls.teacher}</Field>
          <Field label="Email">{cls.teacher_email && <a href={`mailto:${cls.teacher_email}`}>{cls.teacher_email}</a>}</Field>
          <Field label="Phone">{cls.teacher_phone && <a href={`tel:${cls.teacher_phone}`}>{cls.teacher_phone}</a>}</Field>
          <Field label="Office hours">{officeHours.length > 0 && officeHours.map((p) => <span key={p.id} className="line">{patternText(p)}</span>)}</Field>
          <div className="field syllabus-field">
            <span className="field-label">Syllabus</span>
            <span className="field-value">
              {syllabusUrl && (
                <a href={syllabusUrl} target="_blank" rel="noreferrer" className="syllabus-link">{cls.syllabus_path!.split('/').pop()}</a>
              )}
              <SyllabusUpload classId={cls.id} hasFile={!!cls.syllabus_path} onUploaded={load} />
            </span>
          </div>
        </div>
      </header>

      <div className="work-bar">
        <div className="seg" role="group" aria-label="Show coursework">
          <button type="button" aria-pressed={!showDone} onClick={() => setShowDone(false)}>To do</button>
          <button type="button" aria-pressed={showDone} onClick={() => setShowDone(true)}>Done</button>
        </div>
        <span className="spacer" />
        <Link to={`/coursework/new?class=${cls.id}`} className="text-button"><Icon name="plus" size={18} />Coursework</Link>
      </div>

      {SECTIONS.map(({ title, kinds }) => {
        const items = shown.filter((w) => kinds.includes(w.kind));
        return (
          <section key={title} className="section">
            <div className="section-head">
              <h2 className="section-title">{title} <span className="count">{items.length}</span></h2>
            </div>
            <ul className="list">
              {items.map((w) => {
                const overdue = !w.is_completed && new Date(w.due_at).getTime() < now;
                return (
                  <li key={w.id} className={w.is_completed ? 'done' : ''}>
                    <Link to={`/coursework/${w.id}`} className="row">
                      <span className="row-main">
                        <span className="row-title">{w.title}</span>
                        <span className="row-sub">
                          {overdue && <span className="overdue">Overdue · </span>}
                          {w.kind[0].toUpperCase() + w.kind.slice(1)} · {formatDateTime(new Date(w.due_at), tz)}
                          {w.kind === 'project' && w.progress != null && ` · ${w.progress}%`}                        </span>
                      </span>
                      <span className="row-end"><Icon name="right" size={18} /></span>
                    </Link>
                  </li>
                );
              })}
              {!items.length && (
                <li className="empty-row">{showDone ? `No ${title.toLowerCase()} done yet.` : `No ${title.toLowerCase()} to do.`}</li>
              )}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
