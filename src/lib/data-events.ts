import { useEffect } from 'react';

// Features don't import each other; when one changes calendar data it announces it here.
const EVENT = 'stayahead:data-changed';

export function notifyDataChanged(): void {
  window.dispatchEvent(new Event(EVENT));
}

export function useDataChanged(callback: () => void): void {
  useEffect(() => {
    window.addEventListener(EVENT, callback);
    return () => window.removeEventListener(EVENT, callback);
  }, [callback]);
}
