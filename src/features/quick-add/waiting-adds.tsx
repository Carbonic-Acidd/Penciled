import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { usePath } from '../../lib/router';
import { useProfile } from '../../lib/use-profile';
import { typedWhen, useWaitingAdds } from './use-waiting-adds';

function EditField({ draft, onDraft, onSave, onCancel }: { draft: string; onDraft: (draft: string) => void; onSave: () => void; onCancel: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.setSelectionRange(field.current.value.length, field.current.value.length);
  }, []);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [draft]);
  const isReturnKey = (typed: string) => typed.length === draft.length + 1 && typed.replace('\n', '') === draft;
  return (
    <form className="waiting-edit" onSubmit={(e) => (e.preventDefault(), onSave())}>
      <textarea
        ref={field}
        rows={1}
        aria-label="Quick add"
        autoComplete="off"
        value={draft}
        onChange={(e) => (isReturnKey(e.target.value) ? onSave() : onDraft(e.target.value))}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Enter') onSave();
          else onCancel();
        }}
      />
      <div className="waiting-actions">
        <button type="submit" className="btn small primary" disabled={!draft.trim()}>Save</button>
        <button type="button" className="text-button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function WaitingAdds({ onClose }: { onClose: () => void }) {
  const { rows, waitingCount, online, problem, status, focusId, startEdit, setDraft, saveEdit, cancelEdit, remove, undoRemove, close } = useWaitingAdds(onClose);
  const tz = useProfile()?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const path = usePath();
  const [openedOn] = useState(path);
  useEffect(() => {
    if (path !== openedOn) onClose();
  }, [path, openedOn, onClose]);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusId) body.current?.querySelector<HTMLElement>(`[data-add="${focusId}"] button`)?.focus({ preventScroll: true });
  }, [focusId]);

  return (
    <Modal title="Waiting to add" className="waiting-sheet" onClose={close}>
      <div ref={body}>
        <p className="waiting-hint">
          {waitingCount === 0 ? 'Nothing is waiting now.' : online ? 'Going in now.' : waitingCount === 1 ? 'It goes in once you’re back online.' : 'They go in once you’re back online.'}
        </p>
        {problem && <p className="error" role="alert">{problem}</p>}
        <ul className="waiting-list">
          {rows.map((row) => (
            <li key={row.add.id} data-add={row.add.id} className={`waiting-row ${row.kind}`}>
              {row.kind === 'editing' ? (
                <EditField draft={row.draft} onDraft={setDraft} onSave={() => void saveEdit()} onCancel={cancelEdit} />
              ) : (
                <>
                  <div className="waiting-words">
                    <span className="waiting-text">{row.add.text}</span>
                    <span className="waiting-when">
                      {row.kind === 'removed' ? 'Removed' : row.kind === 'sending' ? 'Adding it now' : typedWhen(row.add, tz)}
                    </span>
                    {row.kind === 'waiting' && row.add.error && <span className="waiting-when">Couldn’t add it yet: {row.add.error}</span>}
                  </div>
                  {row.kind === 'waiting' && (
                    <>
                      <button type="button" className="icon-button" aria-label={`Edit “${row.add.text}”`} onClick={() => void startEdit(row.add.id)}><Icon name="edit" size={18} /></button>
                      <button type="button" className="icon-button" aria-label={`Remove “${row.add.text}”`} onClick={() => void remove(row.add.id)}><Icon name="eraser" size={18} /></button>
                    </>
                  )}
                  {row.kind === 'removed' && <button type="button" className="text-button" aria-label={`Undo removing “${row.add.text}”`} onClick={() => void undoRemove(row.add)}>Undo</button>}
                </>
              )}
            </li>
          ))}
        </ul>
        <div className="sr-only" role="status">{status}</div>
      </div>
    </Modal>
  );
}
