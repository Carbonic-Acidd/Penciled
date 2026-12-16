import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import type { Tables } from '../../../shared/database.types';
import { Field } from '../../components/field';
import { Icon } from '../../components/icon';
import { useDataChanged } from '../../lib/data-events';
import { formatDateTime, formatWallTime, WEEKDAY_NAMES } from '../../lib/format';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { SyllabusUpload } from './syllabus-upload';

type ClassRow = Tables<'classes'> & { class_patterns: Tables<'class_patterns'>[] };

const patternText = (p: Tables<'class_patterns'>) =>
  `${p.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', ')} ${formatWallTime(p.start_time)}–${formatWallTime(p.end_time)}${p.location ? ` · ${p.location}` : ''}`;

export function ClassPage({ id }: { id: string }) {
  const tz = useProfile()?.timezone;
  const [cls, setCls] = useState<ClassRow | null>(null);
  const [coursework, setCoursework] = useState<Tables<'coursework'>[]>([]);
  const [syllabusUrl, setSyllabusUrl] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [c, w] = await Promise.all([
      supabase.from('classes').select('*, class_patterns(*)').eq('id', id).single(),
      supabase.from('coursework').select('*').eq('class_id', id).gte('due_at', new Date(Date.now() - 86_400_000).toISOString()).order('due_at'),
    ]);
    if (c.error) return setError(c.error.message);
    setCls(c.data);
    setCoursework(w.data ?? []);
    if (c.data.syllabus_path) {
      const signed = await supabase.storage.from('syllabi').createSignedUrl(c.data.syllabus_path, 3600);
      setSyllabusUrl(signed.data?.signedUrl ?? null);
    }
  }, [id]);
  useEffect(() => void load(), [load]);
  useDataChanged(load);

  if (error) return <div className="page"><p className="error">{error}</p></div>;
  if (!cls || !tz) return null;
  const meetings = cls.class_patterns.filter((p) => p.kind === 'meeting');
  const officeHours = cls.class_patterns.filter((p) => p.kind === 'office_hours');
  const color = { '--c': cls.color } as CSSProperties;

  return (
    <div className="page">
      <Link to="/classes" className="back-link"><Icon name="left" size={18} />Classes</Link>
      <div className="page-head class-head" style={color}>
        <span className="row-edge" />
        <h1 className="page-title">{cls.name}</h1>
        <span className="spacer" />
        <Link to={`/classes/${cls.id}/edit`} className="icon-button" aria-label="Edit class"><Icon name="edit" /></Link>
      </div>
      {meetings.length > 0 && <div className="page-sub">{meetings.map((p) => <div key={p.id}>{patternText(p)}</div>)}</div>}

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Coming up</h2>
          <span className="spacer" />
          <Link to={`/coursework/new?class=${cls.id}`} className="text-button"><Icon name="plus" size={18} />Add</Link>
        </div>
        <ul className="list">
          {coursework.map((w) => (
            <li key={w.id} className={w.is_completed ? 'done' : ''}>
              <Link to={`/coursework/${w.id}`} className="row" style={color}>
                <span className="ring" />
                <span className="row-main">
                  <span className="row-title">{w.title}</span>
                  <span className="row-sub">
                    {w.kind[0].toUpperCase() + w.kind.slice(1)} · {formatDateTime(new Date(w.due_at), tz)}
                    {w.kind === 'project' && w.progress != null && ` · ${w.progress}%`}
                  </span>
                </span>
                <span className="row-end"><Icon name="right" size={18} /></span>
              </Link>
            </li>
          ))}
          {!coursework.length && <li className="empty-row">Nothing coming up.</li>}
        </ul>
      </section>

      <section className="section">
        <div className="section-head"><h2 className="section-title">Details</h2></div>
        <div className="card">
          <Field label="Location">{cls.location}</Field>
          <Field label="Teacher">{cls.teacher}</Field>
          <Field label="Email">{cls.teacher_email && <a href={`mailto:${cls.teacher_email}`}>{cls.teacher_email}</a>}</Field>
          <Field label="Phone">{cls.teacher_phone && <a href={`tel:${cls.teacher_phone}`}>{cls.teacher_phone}</a>}</Field>
          {officeHours.map((p) => <Field key={p.id} label="Office hours">{patternText(p)}</Field>)}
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
      </section>
    </div>
  );
}
