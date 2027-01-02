import { useCallback, useEffect, useRef, useState, type ClipboardEvent } from 'react';
import { PHOTO_EMPTY, PHOTO_UNREADABLE, photoDraftSchema, photoRows, type PhotoContext, type PhotoItem } from '../../../shared/photo';
import { Icon } from '../../components/icon';
import { Toast, UNDO_FAILED } from '../../components/toast';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { useOnline } from '../../lib/online';
import { loadPhotoContext, removePhotoItems, savePhotoDrafts, shrinkPhoto, type PhotoDraft } from './photo';
import { PhotoListItem } from './photo-list-item';
import { morphSheet } from './sheet-morph';

type Listed = { id: string; item: PhotoItem; checked: boolean };
type State =
  | { kind: 'idle' }
  | { kind: 'failed'; message: string }
  | { kind: 'reading'; photo: string | null }
  | { kind: 'found'; photo: string; context: PhotoContext; list: Listed[]; editing: string | null; saving: boolean; error: string };
type Added = { kind: 'added'; drafts: PhotoDraft[]; undoFailed?: true } | { kind: 'stuck'; message: string };

const IDLE: State = { kind: 'idle' };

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
    const show = (next: State) => mine === run.current && morphSheet(() => setState(next));
    onStart();
    show({ kind: 'reading', photo: null });
    try {
      const image = await shrinkPhoto(file);
      if (mine === run.current) setState({ kind: 'reading', photo: image });
      const { items } = photoDraftSchema.parse(await api('/api/quick-add?photo', { image }));
      if (!items.length) return show({ kind: 'failed', message: PHOTO_EMPTY });
      const context = await loadPhotoContext();
      const list = photoRows(items, context).map((row, i) => ({ id: crypto.randomUUID(), item: items[i], checked: row.state === 'ready' && !row.note }));
      show({ kind: 'found', photo: image, context, list, editing: null, saving: false, error: '' });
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

  async function save(now: Extract<State, { kind: 'found' }>, drafts: PhotoDraft[]) {
    const mine = run.current;
    const found = { ...now, editing: null };
    setState({ ...found, saving: true, error: '' });
    try {
      const isRetry = !!now.error;
      if (isRetry) await removePhotoItems(now.list);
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
      await removePhotoItems(drafts);
    } catch {
      setAdded((now) => now ?? { kind: 'added', drafts, undoFailed: true });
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
    const rows = state.kind === 'found' ? photoRows(state.list.map((l) => l.item), state.context) : [];
    const drafts = state.kind === 'found' ? state.list.flatMap(({ id, checked }, i) => {
      const row = rows[i];
      return checked && row.state === 'ready' ? [{ id, write: row.write }] : [];
    }) : [];
    panel = (
      <section className="photo-panel" aria-label="From your photo" tabIndex={-1} ref={takeFocus}>
        <div className="photo-head">
          <span className="photo-thumb" aria-hidden>
            <Icon name="camera" size={18} />
            {state.photo && <img src={`data:image/jpeg;base64,${state.photo}`} alt="" width={56} height={56} />}
          </span>
          <div className="photo-said">
            <p role="status"><span key={state.kind}>{state.kind === 'reading' ? 'Reading your photo…' : 'Here’s what I found'}</span></p>
            <svg className={`photo-scribble ${state.kind}`} viewBox="0 0 150 12" aria-hidden>
              <path pathLength={100} d="M3 7C7 2 12 2 17 6S28 11 34 6 45 2 51 6 62 10 68 6 79 1 85 6 96 11 102 6 113 2 119 6 130 10 136 6 143 3 147 5" />
            </svg>
          </div>
        </div>
        {state.kind === 'found' && (
          <>
            <ul className="photo-list">
              {state.list.map((listed, i) => {
                const change = (patch: Partial<Listed>) => setState({ ...state, list: state.list.map((l) => (l === listed ? { ...l, ...patch } : l)) });
                return (
                  <PhotoListItem
                    key={listed.id}
                    item={listed.item}
                    row={rows[i]}
                    context={state.context}
                    checked={listed.checked}
                    editing={state.editing === listed.id}
                    saving={state.saving}
                    onCheck={(checked) => change({ checked })}
                    onChange={(item) => change({ item })}
                    onEdit={(editing) => setState({ ...state, editing: editing ? listed.id : null })}
                  />
                );
              })}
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
      <span className="added-text">{added.kind === 'added' ? `Added ${added.drafts.length} from your photo` : added.message}{added.kind === 'added' && added.undoFailed && <span className="toast-note">{UNDO_FAILED}</span>}</span>
    </Toast>
  );

  const active = state.kind === 'reading' || state.kind === 'found';

  return { active, startOver: () => void (active && morphSheet(leave)), button, panel, toast, paste, abandon, dismiss };
}
