import { useEffect, type ReactNode } from 'react';

export function Toast({ children, onClose, ms = 10_000 }: { children: ReactNode; onClose: () => void; ms?: number }) {
  useEffect(() => {
    const t = setTimeout(onClose, ms);
    return () => clearTimeout(t);
  }, [onClose, ms]);
  return (
    <div className="toast" role="status">
      {children}
      <button type="button" className="close" aria-label="Dismiss" onClick={onClose}>×</button>
    </div>
  );
}
