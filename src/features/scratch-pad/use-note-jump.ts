import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { noteOpeners, type NoteTarget } from '../../lib/open-note';
import { showLine } from './show-line';

type Jump = {
  trigger: RefObject<HTMLButtonElement | null>;
  field: RefObject<HTMLTextAreaElement | null>;
  shown: { id: string; body: string } | undefined;
  onOpen: (tabId: string) => void;
};

export function useNoteJump({ trigger, field, shown, onOpen }: Jump) {
  const [target, setTarget] = useState<NoteTarget | null>(null);

  useEffect(() => {
    const open = (next: NoteTarget) => {
      if (!trigger.current?.getClientRects().length) return false;
      onOpen(next.tabId);
      setTarget(next);
      return true;
    };
    noteOpeners.add(open);
    return () => void noteOpeners.delete(open);
  });

  useLayoutEffect(() => {
    field.current?.removeAttribute('data-found');
  }, [field, shown?.id, shown?.body]);

  useLayoutEffect(() => {
    if (field.current && target?.line) showLine(field.current, target.line);
  }, [field, target]);

  return { target, forget: () => setTarget(null) };
}
