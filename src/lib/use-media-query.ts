import { useSyncExternalStore } from 'react';

type Query = { subscribe: (cb: () => void) => () => void; matches: () => boolean };
// One MediaQueryList per query, so the subscription stays the same across renders (an inline one re-subscribes every render).
const queries = new Map<string, Query>();

function query(media: string): Query {
  let q = queries.get(media);
  if (!q) {
    const m = matchMedia(media);
    q = {
      subscribe(cb) {
        m.addEventListener('change', cb);
        return () => m.removeEventListener('change', cb);
      },
      matches: () => m.matches,
    };
    queries.set(media, q);
  }
  return q;
}

/** True while the media query matches; follows resizes and rotation. */
export function useMediaQuery(media: string): boolean {
  const q = query(media);
  return useSyncExternalStore(q.subscribe, q.matches);
}

export const WIDE = '(min-width: 760px)';
/** Touch phones type on the app's own keyboard (src/components/sketch-keyboard) instead of the system one. */
export const OWN_KEYS = '(max-width: 759px) and (pointer: coarse)';

export const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
