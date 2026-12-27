import type { MouseEvent } from 'react';
import { addedMessage } from './line-sentence';
import type { LineNote } from './use-line-add';

export function LineResult({ note, offline, onUndo }: { note: LineNote | null; offline: boolean; onUndo: (e: MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <div className="pad-added" aria-live="polite">
      {note?.kind === 'said' && note.message}
      {note?.kind === 'added' && (
        <>
          {addedMessage(note.result)}
          <button type="button" className="text-button" data-keeps-keys disabled={offline || note.undoing} onMouseDown={(e) => e.preventDefault()} onClick={onUndo}>Undo</button>
          {note.result.skipped?.map((line, i) => <span key={i} className="skipped">{line}</span>)}
          {note.error && <span className="failed">{note.error}</span>}
        </>
      )}
    </div>
  );
}
