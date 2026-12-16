import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icon';

// One toast at a time: a new one closes the one before, so an older Undo is never hidden underneath it.
let closeCurrent: (() => void) | null = null;

export function Toast({ children, onClose, ms = 10_000 }: { children: ReactNode; onClose: () => void; ms?: number }) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const mine = () => close.current();
    closeCurrent?.();
    closeCurrent = mine;
    return () => {
      if (closeCurrent === mine) closeCurrent = null;
    };
  }, []);
  useEffect(() => {
    const t = setTimeout(onClose, ms);
    return () => clearTimeout(t);
  }, [onClose, ms]);
  return createPortal(
    <div className="toast" role="status">
      {children}
      <button type="button" className="close" aria-label="Dismiss" onClick={onClose}><Icon name="close" size={18} /></button>
    </div>,
    document.body,
  );
}
