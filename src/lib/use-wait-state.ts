import { useEffect, useState } from 'react';

const SAVED_MS = 280;

export function useWaitState(waiting: boolean, done: boolean): 'waiting' | 'saved' | null {
  const [last, setLast] = useState({ waiting, done, saved: false });
  if (last.waiting !== waiting || last.done !== done) setLast({ waiting, done, saved: last.waiting && !waiting && last.done === done });
  useEffect(() => {
    if (!last.saved) return;
    const timer = setTimeout(() => setLast((l) => ({ ...l, saved: false })), SAVED_MS);
    return () => clearTimeout(timer);
  }, [last.saved]);
  return waiting ? 'waiting' : last.saved ? 'saved' : null;
}
