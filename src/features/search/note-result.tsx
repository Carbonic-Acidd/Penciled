import type { ComponentProps, CSSProperties, ReactNode } from 'react';
import { Icon } from '../../components/icon';
import type { NoteHit } from './find-notes';

type Props = Omit<ComponentProps<'li'>, 'title'> & { note: NoteHit; title: ReactNode };

export function NoteResult({ note, title, ...option }: Props) {
  return (
    <li {...option} className="agenda-item note-result" style={{ '--c': note.color } as CSSProperties}>
      <span className="note-tile"><Icon name="note" size={16} /></span>
      <span className="agenda-open">
        <span className="what">
          <span className="title"><span className="ink">{title}</span></span>
          <span className="meta"><span className="sr-only">Note, </span>{note.detail}</span>
        </span>
      </span>
    </li>
  );
}
