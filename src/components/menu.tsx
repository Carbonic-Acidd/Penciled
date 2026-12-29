import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useDismiss } from '../lib/use-dismiss';

/** A button that opens a small popover panel; closes on outside tap or Escape. `children` get a close function. */
export function Menu({ button, label, children, className = '' }: {
  button: ReactNode;
  label: string;
  children: (close: () => void) => ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [refocus, setRefocus] = useState(false);
  const close = () => (setOpen(false), setRefocus(true));
  useEffect(() => {
    if (!refocus) return;
    trigger.current?.focus();
    setRefocus(false);
  }, [refocus]);
  const dismiss = useCallback((escaped: boolean) => {
    setOpen(false);
    if (escaped) trigger.current?.focus();
  }, []);
  useDismiss(open, ref, dismiss);
  return (
    <div className={`menu ${className}`} ref={ref}>
      <button type="button" ref={trigger} className="icon-button" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {button}
      </button>
      {open && <div className="menu-panel">{children(close)}</div>}
    </div>
  );
}
