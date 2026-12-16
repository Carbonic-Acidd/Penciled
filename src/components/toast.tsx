import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icon';

export function Toast({ children, onClose, ms = 10_000 }: { children: ReactNode; onClose: () => void; ms?: number }) {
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
