import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Icon } from '../../components/icon';
import { showCaret } from '../../components/sketch-keyboard/show-caret';
import { findLinks } from './find-links';

const PAUSE_MS = 700;

function useAfterPause(value: string) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

export function NoteLinks({ body }: { body: string }) {
  const settled = useAfterPause(body);
  const links = useMemo(() => findLinks(settled), [settled]);
  const shown = links.length > 0;
  useLayoutEffect(() => {
    const field = document.activeElement;
    if (shown && field instanceof HTMLTextAreaElement) showCaret(field);
  }, [shown]);
  if (!shown) return null;
  return (
    <div className="note-links" data-keeps-keys>
      <Icon name="external" size={16} />
      <ul aria-label="Links in this note">
        {links.map((l) => (
          <li key={l.href}>
            <a href={l.href} title={l.href} target="_blank" rel="noopener noreferrer" onMouseDown={(e) => e.preventDefault()}>{l.label}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}
