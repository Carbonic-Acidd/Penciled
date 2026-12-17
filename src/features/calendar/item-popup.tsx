import { useRef, useState, type CSSProperties } from 'react';
import { Field } from '../../components/field';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { erase } from '../../lib/erase';
import { formatDate, formatDateTime, formatDuration, formatTime, WEEKDAY_NAMES } from '../../lib/format';
import { Link, navigate } from '../../lib/router';
import type { CalendarItem } from './build-items';
import { canUndoQuickAdd, undoQuickAdd } from './actions';

const TYPE_LABEL: Record<string, string> = { class: 'Class', event: 'Event', assignment: 'Assignment', quiz: 'Quiz', exam: 'Exam', project: 'Project' };

/** Item details as a sheet: what and when up top, only the filled fields, then one primary action. */
export function ItemPopup({ item, tz, onClose, onChanged, onComplete }: {
  item: CalendarItem;
  tz: string;
  onClose: () => void;
  onChanged: () => void;
  onComplete: (done: boolean) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const headRef = useRef<HTMLDivElement>(null);
  // Mark done: the pencil strikes the title on the sheet first, then it closes.
  const [striking, setStriking] = useState(false);
  const toggleDone = () => run(async () => {
    if (!item.isCompleted && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setStriking(true);
      await new Promise((r) => setTimeout(r, 380));
    }
    try {
      await onComplete(!item.isCompleted);
    } finally {
      setStriking(false);
    }
  });

  async function run(action: () => Promise<void>, after?: () => void) {
    setBusy(true);
    setError('');
    try {
      await action();
      after?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // The whole sheet is rubbed out, then the item is deleted; if that fails the sheet comes back with the error.
  const undoAdd = () => {
    const sheet = headRef.current?.closest('.modal');
    return run(async () => {
      await erase(sheet, { eraser: true, at: headRef.current?.querySelector('.item-title') });
      try {
        await undoQuickAdd(item);
      } catch (e) {
        sheet?.classList.remove('erasing', 'with-eraser');
        throw e;
      }
    }, () => (onChanged(), onClose()));
  };

  const ev = item.event;
  const cw = item.coursework;
  const when = item.isMarker
    ? `Due ${formatDateTime(item.startsAt, tz)}`
    : item.endsAt && item.endsAt.getTime() - item.startsAt.getTime() >= 86_400_000
      ? `${formatDateTime(item.startsAt, tz)} – ${formatDateTime(item.endsAt, tz)}`
      : `${formatDate(item.date)}, ${formatTime(item.startsAt, tz)}${item.endsAt ? ` – ${formatTime(item.endsAt, tz)}` : ''}`;
  const editPath = item.type === 'class' ? `/classes/${item.itemId}/edit` : item.type === 'event' ? `/events/${item.itemId}` : `/coursework/${item.itemId}`;

  const head = (
    <div ref={headRef} className={`item-head${item.isCompleted || striking ? ' done' : ''}${striking ? ' striking' : ''}`} style={{ '--c': item.color } as CSSProperties}>
      <span className="edge" />
      <div>
        <div className="item-kind">{TYPE_LABEL[item.type]}{item.isCompleted && ', done'}</div>
        <h2 className="item-title"><span className="ink">{item.title}</span></h2>
        <div className="item-when">{when}</div>
      </div>
    </div>
  );

  return (
    <Modal title={item.title} head={head} onClose={onClose}>
      <div className={`item-fields${item.isCompleted ? ' done' : ''}`}>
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
        {cw && item.cls && <Field label="Class"><Link to={`/classes/${item.cls.id}`}>{item.cls.name}</Link></Field>}
        {cw?.duration_minutes != null && item.type === 'exam' && <Field label="Length">{formatDuration(cw.duration_minutes)}</Field>}
        {cw?.kind === 'project' && cw.progress != null && (
          <Field label="Progress"><progress max={100} value={cw.progress} /> {cw.progress}%</Field>
        )}
        <Field label="Details">{cw?.details}</Field>
        <Field label="Notes">{ev?.notes}</Field>
        <Field label="Link">{ev?.link && <a href={ev.link} target="_blank" rel="noreferrer">{ev.link}</a>}</Field>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="sheet-actions">
        {item.type === 'class' ? (
          // For a class the usual next step is its page (coursework, syllabus); marking a meeting done is rarer.
          <button type="button" className="btn block done-btn primary" onClick={() => navigate(`/classes/${item.itemId}`)}><Icon name="book" />Open class</button>
        ) : (
          <button type="button" className={`btn block done-btn${item.isCompleted ? '' : ' primary'}`} disabled={busy} onClick={toggleDone}>
            <Icon name="check" />{item.isCompleted ? 'Mark not done' : 'Mark done'}
          </button>
        )}
        <div className="secondary">
          {item.type === 'class' && (
            <button type="button" className="btn" disabled={busy} onClick={toggleDone}>
              <Icon name="check" size={18} />{item.isCompleted ? 'Not done' : 'Mark done'}
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={() => navigate(editPath)}><Icon name="edit" size={18} />Edit</button>
          {cw?.canvas_url && <a className="btn" href={cw.canvas_url} target="_blank" rel="noreferrer"><Icon name="external" size={18} />Canvas</a>}
        </div>
        {canUndoQuickAdd(item) && (
          <button type="button" className="text-button danger undo-add" disabled={busy} onClick={undoAdd}><Icon name="eraser" size={18} />Undo add</button>
        )}
      </div>
    </Modal>
  );
}
