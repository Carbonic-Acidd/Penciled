import { useState } from 'react';
import { Field } from '../../components/field';
import { Modal } from '../../components/modal';
import { formatDate, formatDateTime, formatDuration, formatTime, WEEKDAY_NAMES } from '../../lib/format';
import { Link, navigate } from '../../lib/router';
import type { CalendarItem } from './build-items';
import { canUndoQuickAdd, setCompleted, undoQuickAdd } from './actions';

const TYPE_LABEL: Record<string, string> = { class: 'Class', event: 'Event', assignment: 'Assignment', quiz: 'Quiz', exam: 'Exam', project: 'Project' };

export function ItemPopup({ item, tz, onClose, onChanged }: { item: CalendarItem; tz: string; onClose: () => void; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(action: () => Promise<void>, close = false) {
    setBusy(true);
    setError('');
    try {
      await action();
      onChanged();
      if (close) onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const ev = item.event;
  const cw = item.coursework;
  const when = item.isMarker
    ? `Due ${formatDateTime(item.startsAt, tz)}`
    : item.endsAt && item.endsAt.getTime() - item.startsAt.getTime() >= 86_400_000
      ? `${formatDateTime(item.startsAt, tz)} – ${formatDateTime(item.endsAt, tz)}`
      : `${formatDate(item.date)}, ${formatTime(item.startsAt, tz)}${item.endsAt ? ` – ${formatTime(item.endsAt, tz)}` : ''}`;
  const editPath = item.type === 'class' ? `/classes/${item.itemId}/edit` : item.type === 'event' ? `/events/${item.itemId}` : `/coursework/${item.itemId}`;

  return (
    <Modal title={item.title} onClose={onClose}>
      <div className={item.isCompleted ? 'done' : ''}>
        <Field label="Type">{TYPE_LABEL[item.type]}{item.isCompleted && ' · completed'}</Field>
        <Field label="When">{when}</Field>
        {ev?.repeat === 'weekly' && (
          <Field label="Repeats">
            Weekly on {ev.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', ')}
            {ev.repeat_until && ` until ${formatDate(ev.repeat_until)}`}
          </Field>
        )}
        <Field label="Location">{item.location}</Field>
        {item.type === 'class' && (
          <>
            <Field label="Teacher">{item.cls?.teacher}</Field>
            <Field label="Email">{item.cls?.teacher_email && <a href={`mailto:${item.cls.teacher_email}`}>{item.cls.teacher_email}</a>}</Field>
          </>
        )}
        {cw && item.cls && (
          <Field label="Class"><Link to={`/classes/${item.cls.id}`}>{item.cls.name}</Link></Field>
        )}
        {cw?.duration_minutes != null && item.type === 'exam' && <Field label="Length">{formatDuration(cw.duration_minutes)}</Field>}
        {cw?.kind === 'project' && cw.progress != null && (
          <Field label="Progress"><progress max={100} value={cw.progress} /> {cw.progress}%</Field>
        )}
        <Field label="Details">{cw?.details}</Field>
        <Field label="Notes">{ev?.notes}</Field>
        <Field label="Link">{ev?.link && <a href={ev.link} target="_blank" rel="noreferrer">{ev.link}</a>}</Field>
        <Field label="Canvas">{cw?.canvas_url && <a href={cw.canvas_url} target="_blank" rel="noreferrer">Open in Canvas</a>}</Field>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => run(() => setCompleted(item, !item.isCompleted), true)}>
          {item.isCompleted ? 'Undo complete' : item.type === 'class' ? 'Complete this meeting' : 'Complete'}
        </button>
        <button type="button" disabled={busy} onClick={() => navigate(editPath)}>Edit</button>
        {item.type === 'class' && <button type="button" onClick={() => navigate(`/classes/${item.itemId}`)}>Open class</button>}
        {canUndoQuickAdd(item) && (
          <button type="button" disabled={busy} onClick={() => run(() => undoQuickAdd(item), true)}>Undo add</button>
        )}
      </div>
    </Modal>
  );
}
