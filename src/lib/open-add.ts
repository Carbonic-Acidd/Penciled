import { useEffect } from 'react';

const EVENT = 'penciled:open-add';

export function openAdd(): void {
  window.dispatchEvent(new Event(EVENT));
}

export function useOpenAdd(active: boolean, open: () => void): void {
  useEffect(() => {
    if (!active) return;
    window.addEventListener(EVENT, open);
    return () => window.removeEventListener(EVENT, open);
  }, [active, open]);
}
