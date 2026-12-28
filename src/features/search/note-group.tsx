import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '../../components/icon';
import type { NoteHit } from './find-notes';

type Props = {
  notes: NoteHit[];
  from: number;
  current: number;
  optionId: (i: number) => string;
  mark: (text: string) => ReactNode;
  onPick: (note: NoteHit) => void;
};

export function NoteGroup({ notes, from, current, optionId, mark, onPick }: Props) {
  return (
    <li className="find-notes" role="group" aria-labelledby="find-notes-heading">
      <div id="find-notes-heading" className="find-notes-heading" role="presentation">Notes</div>
      <ul role="presentation">
        {notes.map((note, i) => (
          <li key={note.key} id={optionId(from + i)} role="option" aria-selected={from + i === current} className="agenda-item note-result" style={{ '--c': note.color } as CSSProperties} onClick={() => onPick(note)}>
            <span className="note-tile"><Icon name="note" size={16} /></span>
            <span className="agenda-open">
              <span className="what">
                <span className="title"><span className="ink">{mark(note.title)}</span></span>
                <span className="meta"><span className="sr-only">Note, </span>{note.detail}</span>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}
