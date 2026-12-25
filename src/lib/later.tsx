import { useEffect, useReducer, useState, type ReactNode } from 'react';
import { Squiggle } from '../components/squiggle';
import { useOnline } from './online';

export type LaterModule<M> = { load: () => Promise<M>; now: () => M | undefined };

export function later<M>(get: () => Promise<M>): LaterModule<M> {
  let ready: M | undefined;
  let loading: Promise<M> | undefined;
  return {
    now: () => ready,
    load: () => (loading ??= get().then(
      (m) => (ready = m),
      (e: unknown) => {
        loading = undefined;
        throw e;
      },
    )),
  };
}

export function afterDelay(ms: number, run: () => void): () => void {
  const timer = setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(run) : run()), ms);
  return () => clearTimeout(timer);
}

export function Later<M>({ of, children }: { of: LaterModule<M>; children: (m: M) => ReactNode }) {
  const [failed, setFailed] = useState(false);
  const [, loaded] = useReducer((n: number) => n + 1, 0);
  const online = useOnline();
  const module = of.now();
  useEffect(() => {
    if (module) return;
    let live = true;
    of.load().then(() => live && loaded(), () => live && setFailed(true));
    return () => void (live = false);
  }, [of, module]);
  if (module) return children(module);
  if (!failed) return <Squiggle />;
  return (
    <div className="empty" role="alert">
      <strong>This page couldn’t load.</strong>
      <span>{online ? 'There may be a new version of Penciled.' : 'You’re offline, and it isn’t saved on this device yet.'}</span>{' '}
      <button type="button" className="text-button" onClick={() => location.reload()}>Reload</button>
    </div>
  );
}
