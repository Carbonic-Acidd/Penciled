import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type CSSProperties } from 'react';
import { PHOTO_EMPTY, PHOTO_UNREADABLE, photoDraftSchema, photoRows, type PhotoRow } from '../../../shared/photo';
import { daysBetween } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Squiggle } from '../../components/squiggle';
import { Toast } from '../../components/toast';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { formatDate, formatWallTime } from '../../lib/format';
import { useOnline } from '../../lib/online';
import { loadPhotoContext, removePhotoDrafts, savePhotoDrafts, shrinkPhoto, type PhotoDraft } from './photo';

type Listed = { id: string; row: PhotoRow; checked: boolean };
type State =
  | { kind: 'idle' }
  | { kind: 'failed'; message: string }
  | { kind: 'reading' }
  | { kind: 'found'; today: string; list: Listed[]; saving: boolean; error: string };
type Added = { kind: 'added'; drafts: PhotoDraft[] } | { kind: 'stuck'; message: string };

const IDLE: State = { kind: 'idle' };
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

function Row({ listed: { row, checked }, today, onCheck }: { listed: Listed; today: string; onCheck: (checked: boolean) => void }) {
  const when = whenLabel(row, today);
  const note = row.state === 'blocked' ? row.reason : row.note;
  return (
    <li>
      <label className={`photo-row${row.state === 'blocked' ? ' blocked' : ''}`}>
        <input type="checkbox" checked={checked} disabled={row.state === 'blocked'} onChange={(e) => onCheck(e.target.checked)} />
        <span className="photo-what">
          <strong>{row.title}</strong>
          {when && <span>{when}</span>}
          {row.location && <span className="muted">{row.location}</span>}
          {row.cls && <span className="class-tag" style={{ '--c': row.cls.color } as CSSProperties}><span className="color-dot" />{row.cls.name}</span>}
          {note && <span className="photo-note">{note}</span>}
        </span>
      </label>
    </li>
  );
}

export function usePhotoAdd(open: boolean, { onStart, onAdded }: { onStart: () => void; onAdded: () => void }) {
  const [state, setState] = useState<State>(IDLE);
  const [added, setAdded] = useState<Added | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const run = useRef(0);
  const online = useOnline();
  const takeFocus = useCallback((el: HTMLElement | null) => el?.focus({ preventScroll: true }), []);
  const leave = useCallback(() => {
    run.current++;
    setState(IDLE);
  }, []);
  useEffect(() => (open ? leave : undefined), [open, leave]);
  const abandon = useCallback(() => void run.current++, []);
  const dismiss = useCallback(() => setState((now) => (now.kind === 'failed' ? IDLE : now)), []);

  async function read(file: Blob) {
    const mine = ++run.current;
    const show = (next: State) => mine === run.current && setState(next);
    onStart();
    setState({ kind: 'reading' });
    try {
      const { items } = photoDraftSchema.parse(await api('/api/quick-add?photo', { image: await shrinkPhoto(file) }));
      if (!items.length) return show({ kind: 'failed', message: PHOTO_EMPTY });
      const context = await loadPhotoContext(items);
      const list = photoRows(items, context).map((row) => ({ id: crypto.randomUUID(), row, checked: row.state === 'ready' && !row.note }));
      show({ kind: 'found', today: context.today, list, saving: false, error: '' });
    } catch {
      show({ kind: 'failed', message: PHOTO_UNREADABLE });
    }
  }

  function paste(e: ClipboardEvent) {
    const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
    if (!file || !online || e.clipboardData.types.includes('text/plain')) return;
    e.preventDefault();
    void read(file);
  }

  async function save(found: Extract<State, { kind: 'found' }>, drafts: PhotoDraft[]) {
    const mine = run.current;
    setState({ ...found, saving: true, error: '' });
    try {
      await savePhotoDrafts(drafts);
    } catch {
      if (mine === run.current) setState({ ...found, error: 'Couldn’t add those. Try again.' });
      else setAdded({ kind: 'stuck', message: 'Couldn’t add those from your photo.' });
      return;
    }
    notifyDataChanged();
    setAdded({ kind: 'added', drafts });
    if (mine === run.current) onAdded();
  }

  async function undo(drafts: PhotoDraft[]) {
    setAdded(null);
    try {
      await removePhotoDrafts(drafts);
    } catch {
      setAdded({ kind: 'stuck', message: 'Couldn’t undo that. Your items are still on the calendar.' });
    }
    notifyDataChanged();
  }

  const button = (
    <>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void read(file);
        }}
      />
      <button type="button" className="btn add-photo" disabled={!online} onClick={() => picker.current?.click()}>
        <Icon name="camera" size={18} />Photo
      </button>
    </>
  );

  let panel = null;
  if (state.kind === 'failed') panel = <p className="add-hint error photo-failed" role="alert">{state.message}</p>;
  else if (state.kind !== 'idle') {
    const drafts = state.kind === 'found' ? state.list.flatMap(({ id, row, checked }) => (checked && row.state === 'ready' ? [{ id, write: row.write }] : [])) : [];
    panel = (
      <section className="photo-panel" aria-label="From your photo" tabIndex={-1} ref={takeFocus}>
        <div className="photo-head">
          <h3>From your photo</h3>
          <button type="button" className="text-button" onClick={leave}>Back</button>
        </div>
        {state.kind === 'reading' ? <Squiggle label="Reading your photo" /> : (
          <>
            <ul className="photo-list">
              {state.list.map((listed) => (
                <Row
                  key={listed.id}
                  listed={listed}
                  today={state.today}
                  onCheck={(checked) => setState({ ...state, list: state.list.map((l) => (l === listed ? { ...l, checked } : l)) })}
                />
              ))}
            </ul>
            {state.error && <p className="add-hint error" role="alert">{state.error}</p>}
            <button type="button" className="btn primary block" disabled={!drafts.length || state.saving || !online} onClick={() => void save(state, drafts)}>
              {drafts.length ? `Add ${drafts.length}` : 'Add'}
            </button>
          </>
        )}
      </section>
    );
  }

  const toast = added && (
    <Toast onClose={() => setAdded(null)} undo={added.kind === 'added' ? () => void undo(added.drafts) : undefined}>
      <span className="added-text">{added.kind === 'added' ? `Added ${added.drafts.length} from your photo` : added.message}</span>
    </Toast>
  );

  return { active: state.kind === 'reading' || state.kind === 'found', button, panel, toast, paste, abandon, dismiss };
}
