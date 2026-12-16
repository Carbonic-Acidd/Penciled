import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import type { Tables } from '../../../shared/database.types';
import { CheckRing } from '../../components/check-ring';
import { Field } from '../../components/field';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { useDataChanged } from '../../lib/data-events';
import { formatDateTime, formatWallTime, WEEKDAY_NAMES } from '../../lib/format';
import { Link } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { useProfile } from '../../lib/use-profile';
import { SyllabusUpload } from './syllabus-upload';

type ClassRow = Tables<'classes'> & { class_patterns: Tables<'class_patterns'>[] };

const days = (p: Tables<'class_patterns'>) => p.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', ');
const hours = (p: Tables<'class_patterns'>) => `${formatWallTime(p.start_time)}–${formatWallTime(p.end_time)}`;
const patternText = (p: Tables<'class_patterns'>) => `${days(p)} ${hours(p)}${p.location ? `, ${p.location}` : ''}`;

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
  if (!cls || !tz) return <Squiggle />;
  const meetings = cls.class_patterns.filter((p) => p.kind === 'meeting');
  const officeHours = cls.class_patterns.filter((p) => p.kind === 'office_hours');
  const color = { '--c': cls.color } as CSSProperties;

  return (
    <div className="page class-page" style={color}>
      <Link to="/classes" className="back-link"><Icon name="left" size={18} />Classes</Link>
      <div className="page-head class-head">
        <h1 className="page-title display class-title">{cls.name}</h1>
        <Link to={`/classes/${cls.id}/edit`} className="icon-button" aria-label="Edit class"><Icon name="edit" /></Link>
      </div>
      {meetings.length > 0 && (
        <ul className="meetings">
          {meetings.map((p) => (
            <li key={p.id}>
              <span className="meeting-days">{days(p)}</span>
              <span>{hours(p)}</span>
              {p.location && <span className="muted">{p.location}</span>}
            </li>
          ))}
        </ul>
      )}

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">Coming up</h2>
          <span className="spacer" />
          <Link to={`/coursework/new?class=${cls.id}`} className="text-button"><Icon name="plus" size={18} />Coursework</Link>
        </div>
        <ul className="list">
          {coursework.map((w) => (
            <li key={w.id} className={w.is_completed ? 'done' : ''}>
              <Link to={`/coursework/${w.id}`} className="row">
                <CheckRing done={w.is_completed} />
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
          {!coursework.length && <li className="empty-row">Nothing due. Add coursework, or upload the syllabus below to find due dates.</li>}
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
