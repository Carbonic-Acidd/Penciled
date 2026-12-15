import { useCallback, useEffect, useState } from 'react';
import type { Tables } from '../../../shared/database.types';
import { Field } from '../../components/field';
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

  if (error) return <p className="error">{error}</p>;
  if (!cls || !tz) return null;
  const meetings = cls.class_patterns.filter((p) => p.kind === 'meeting');
  const officeHours = cls.class_patterns.filter((p) => p.kind === 'office_hours');

  return (
    <div>
      <div className="cal-bar">
        <span className="color-dot" style={{ background: cls.color }} />
        <h2 className="cal-title">{cls.name}</h2>
        <span className="spacer" />
        <Link to={`/classes/${cls.id}/edit`}>Edit</Link>
      </div>
      <section className="card">
        {meetings.map((p) => <Field key={p.id} label="Meets">{patternText(p)}</Field>)}
        <Field label="Location">{cls.location}</Field>
        <Field label="Teacher">{cls.teacher}</Field>
        <Field label="Email">{cls.teacher_email && <a href={`mailto:${cls.teacher_email}`}>{cls.teacher_email}</a>}</Field>
        <Field label="Phone">{cls.teacher_phone && <a href={`tel:${cls.teacher_phone}`}>{cls.teacher_phone}</a>}</Field>
        {officeHours.map((p) => <Field key={p.id} label="Office hours">{patternText(p)}</Field>)}
        <Field label="Syllabus">{syllabusUrl && <a href={syllabusUrl} target="_blank" rel="noreferrer">{cls.syllabus_path!.split('/').pop()}</a>}</Field>
        <SyllabusUpload classId={cls.id} onUploaded={load} />
      </section>
      <section>
        <div className="cal-bar">
          <h3>Upcoming</h3>
          <span className="spacer" />
          <Link to={`/coursework/new?class=${cls.id}`}>+ Coursework</Link>
        </div>
        <ul className="plain">
          {coursework.map((w) => (
            <li key={w.id} className={w.is_completed ? 'done' : ''}>
              <Link to={`/coursework/${w.id}`}>{w.title}</Link>
              <span className="muted"> · {w.kind} · {formatDateTime(new Date(w.due_at), tz)}{w.kind === 'project' && w.progress != null && ` · ${w.progress}%`}</span>
            </li>
          ))}
          {!coursework.length && <li className="muted">Nothing coming up.</li>}
        </ul>
      </section>
    </div>
  );
}
