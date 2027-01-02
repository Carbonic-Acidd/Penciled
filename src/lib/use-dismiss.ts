import { useEffect, type RefObject } from 'react';

export function useDismiss(open: boolean, inside: RefObject<Pick<Node, 'contains'> | null>, onDismiss: (escaped: boolean) => void) {
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (inside.current?.contains(e.target as Node)) return;
      onDismiss(false);
      if (e.button !== 0) return;
      const keepFromOpeningWhatIsBeneath = (c: MouseEvent) => (c.stopPropagation(), c.preventDefault());
      window.addEventListener('click', keepFromOpeningWhatIsBeneath, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', keepFromOpeningWhatIsBeneath, { capture: true }), 400);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss(true);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, inside, onDismiss]);
}
