import { useState, type ReactNode } from 'react';
import type { Tables } from '../../../shared/database.types';
import { Icon, type IconName } from '../../components/icon';
import { formatWallTime, WEEKDAY_NAMES } from '../../lib/format';
import { ownRoom, telHref } from './class-info';
import { semesterDates } from './classes-page';
import { SyllabusUpload } from './syllabus-upload';

type Pattern = Tables<'class_patterns'>;
export type ClassRow = Tables<'classes'> & { class_patterns: Pattern[] };

function Fact({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  return (
    <div className="fact">
      <span className="fact-icon"><Icon name={icon} size={18} /></span>
      <div className="fact-body">
        <span className="fact-label">{label}</span>
        {children}
      </div>
    </div>
  );
}

function WeeklyTimes({ patterns, classRoom }: { patterns: Pattern[]; classRoom: string | null }) {
  return patterns.map((p) => {
    const room = ownRoom(p.location, classRoom);
    return (
      <div key={p.id} className="fact-time">
        <span className="week-dots" aria-hidden>
          {WEEKDAY_NAMES.map((name, day) => <span key={name} className={p.weekdays.includes(day) ? 'on' : undefined}>{name[0]}</span>)}
        </span>
        <span className="fact-when">
          <span>
            <span className="sr-only">{p.weekdays.map((day) => WEEKDAY_NAMES[day]).join(', ')} </span>
            {formatWallTime(p.start_time)} – {formatWallTime(p.end_time)}
          </span>
          {room && <span className="fact-place">{room}</span>}
        </span>
      </div>
    );
  });
}

export function ClassCard({ cls, syllabusUrl, onUploaded }: { cls: ClassRow; syllabusUrl: string | null; onUploaded: () => void }) {
  const [open, setOpen] = useState(false);
  const meetings = cls.class_patterns.filter((p) => p.kind === 'meeting');
  const officeHours = cls.class_patterns.filter((p) => p.kind === 'office_hours');
  return (
    <div className="class-card">
      <div className="class-card-head">
        {(cls.teacher || cls.location) && (
          <div className="class-card-who">
            {cls.teacher && <span className="class-card-line teacher"><span className="fact-icon"><Icon name="cap" size={18} label="Professor" /></span><span>{cls.teacher}</span></span>}
            {cls.location && <span className="class-card-line"><span className="fact-icon"><Icon name="pin" size={18} label="Location" /></span><span>{cls.location}</span></span>}
          </div>
        )}
        <button type="button" className="class-card-toggle" aria-expanded={open} aria-controls="class-details" onClick={() => setOpen(!open)}>
          Details<Icon name="right" size={18} />
        </button>
      </div>
      <div id="class-details" className="class-card-more">
        <div className="class-card-facts">
          {meetings.length > 0 && <Fact icon="clock" label="Meets"><WeeklyTimes patterns={meetings} classRoom={cls.location} /></Fact>}
          {officeHours.length > 0 && <Fact icon="chat" label="Office hours"><WeeklyTimes patterns={officeHours} classRoom={null} /></Fact>}
          {(cls.teacher_email || cls.teacher_phone) && (
            <Fact icon="mail" label="Contact">
              {cls.teacher_email && <a href={`mailto:${cls.teacher_email}`}>{cls.teacher_email}</a>}
              {cls.teacher_phone && <a href={telHref(cls.teacher_phone)}>{cls.teacher_phone}</a>}
            </Fact>
          )}
          <Fact icon="calendar" label="Runs"><span>{semesterDates(cls)}</span></Fact>
          <Fact icon="note" label="Syllabus">
            {syllabusUrl && <a href={syllabusUrl} target="_blank" rel="noreferrer">{cls.syllabus_path?.split('/').pop()}</a>}
            <SyllabusUpload classId={cls.id} current={cls.syllabus_path} onUploaded={onUploaded} />
          </Fact>
        </div>
      </div>
    </div>
  );
}
