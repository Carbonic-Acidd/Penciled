import { useCallback, useRef, type CSSProperties } from 'react';
import { COURSEWORK_LABELS } from '../../../shared/coursework';
import { MAX_WORDS, type PhotoContext, type PhotoItem, type PhotoRow } from '../../../shared/photo';
import { QUICK_ADD_KINDS } from '../../../shared/quick-add';
import { daysBetween, FIRST_DATE, LAST_DATE } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { formatDate, formatWallTime, keepLength } from '../../lib/format';

const FAR_OFF_DAYS = 300;

function dayLabel(date: string, today: string): string {
  const away = daysBetween(today, date);
  const needsYear = away > FAR_OFF_DAYS || (away < 0 && date.slice(0, 4) !== today.slice(0, 4));
  return formatDate(date, { weekday: 'short', month: 'short', day: 'numeric', ...(needsYear && { year: 'numeric' }) });
}

function whenLabel({ date, startTime, endTime, due }: PhotoRow, today: string): string {
  const time = startTime && `${formatWallTime(startTime)}${endTime ? `–${formatWallTime(endTime)}` : ''}`;
  const when = [date && dayLabel(date, today), time].filter(Boolean).join(', ');
  return due && date ? `Due ${when}` : when;
}

function scrollWhole(row: HTMLElement) {
  const list = row.parentElement!;
  const { top, bottom } = row.getBoundingClientRect();
  const box = list.getBoundingClientRect();
  if (bottom > box.bottom) list.scrollTop += Math.min(bottom - box.bottom, top - box.top);
}

function Editor({ item, classes, onChange }: { item: PhotoItem; classes: PhotoContext['classes']; onChange: (item: PhotoItem) => void }) {
  const set = (patch: Partial<PhotoItem>) => onChange({ ...item, ...patch });
  const isEvent = item.kind === 'event';
  const cls = isEvent ? undefined : classes.find((c) => c.id === item.classId);
  const isDue = !!cls && item.kind !== 'exam';
  const chosen = useRef({ start: item.startTime, end: item.endTime });
  const setStart = (typed: string) => {
    const { start, end } = chosen.current;
    set({ startTime: typed || null, endTime: start && end ? keepLength(start, end, typed) : end });
  };
  const setEnd = (typed: string) => {
    chosen.current = { start: item.startTime, end: typed || null };
    set({ endTime: typed || null });
  };
  const takeFocus = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    el.focus({ preventScroll: true });
    scrollWhole(el.closest('li')!);
  }, []);
  return (
    <div className="review-editor" role="group" aria-label={`Edit ${item.title.trim() || 'item'}`} tabIndex={-1} ref={takeFocus}>
      <label>Title<input value={item.title} maxLength={MAX_WORDS} onChange={(e) => set({ title: e.target.value })} /></label>
      <div className="two">
        <label>Type
          <select value={item.kind} onChange={(e) => set({ kind: QUICK_ADD_KINDS.find((k) => k === e.target.value) ?? item.kind })}>
            {QUICK_ADD_KINDS.map((k) => <option key={k} value={k}>{COURSEWORK_LABELS[k] ?? 'Event'}</option>)}
          </select>
        </label>
        {!isEvent && classes.length > 0 && (
          <label>Class
            <select value={cls?.id ?? ''} onChange={(e) => set({ classId: e.target.value || null })}>
              <option value="">No class</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        <label>Date<input type="date" min={FIRST_DATE} max={LAST_DATE} value={item.date ?? ''} onChange={(e) => set({ date: e.target.value || null })} /></label>
        <label>{isDue ? 'Due time' : 'Start'}<input type="time" value={item.startTime ?? ''} onChange={(e) => setStart(e.target.value)} /></label>
        {!isDue && <label>End<input type="time" disabled={!item.startTime} value={item.endTime ?? ''} onChange={(e) => setEnd(e.target.value)} /></label>}
      </div>
      <label>Location<input value={item.location ?? ''} maxLength={MAX_WORDS} onChange={(e) => set({ location: e.target.value || null })} /></label>
    </div>
  );
}

export function PhotoListItem({ item, row, context, checked, editing, saving, onCheck, onChange, onEdit }: {
  item: PhotoItem;
  row: PhotoRow;
  context: PhotoContext;
  checked: boolean;
  editing: boolean;
  saving: boolean;
  onCheck: (checked: boolean) => void;
  onChange: (item: PhotoItem) => void;
  onEdit: (editing: boolean) => void;
}) {
  const editButton = useRef<HTMLButtonElement>(null);
  const when = whenLabel(row, context.today);
  const isBlocked = row.state === 'blocked';
  const note = isBlocked ? row.reason : row.note;
  const name = row.title || 'item';
  return (
    <li
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !editing) return;
        e.stopPropagation();
        editButton.current?.focus();
        onEdit(false);
      }}
    >
      <div className="photo-line">
        <label className={`photo-row${isBlocked ? ' blocked' : ''}`} onClick={isBlocked && !saving ? () => onEdit(true) : undefined}>
          <input type="checkbox" checked={checked && !isBlocked} disabled={isBlocked} onChange={(e) => onCheck(e.target.checked)} />
          <span className="photo-what">
            {row.title && <strong>{row.title}</strong>}
            {when && <span>{when}</span>}
            {row.location && <span className="muted">{row.location}</span>}
            {row.cls && <span className="class-tag" style={{ '--c': row.cls.color } as CSSProperties}><span className="color-dot" />{row.cls.name}</span>}
            {note && <span className="photo-note">{note}</span>}
          </span>
        </label>
        <button
          ref={editButton}
          type="button"
          className={`photo-edit ${editing ? 'text-button' : 'icon-button'}`}
          aria-label={editing ? `Done editing ${name}` : `Edit ${name}`}
          disabled={saving}
          onClick={() => onEdit(!editing)}
        >
          {editing ? 'Done' : <Icon name="edit" size={18} />}
        </button>
      </div>
      {editing && <Editor item={item} classes={context.classes} onChange={onChange} />}
    </li>
  );
}
