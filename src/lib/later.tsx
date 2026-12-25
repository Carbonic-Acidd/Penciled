import { useEffect, useReducer, useState, type ReactNode } from 'react';
import { Squiggle } from '../components/squiggle';
import { isOnline, onBackOnline } from './online';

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

const FIRST_SCREEN_MS = 2000;

export function afterFirstScreen(run: () => void): () => void {
  const timer = setTimeout(() => ('requestIdleCallback' in window ? requestIdleCallback(run) : run()), FIRST_SCREEN_MS);
  return () => clearTimeout(timer);
}

const RELOADED_KEY = 'penciled.reloaded-at';
const RELOAD_ONCE_MS = 60_000;

export function reloadForNewVersion(): boolean {
  if (!isOnline() || Date.now() - Number(sessionStorage.getItem(RELOADED_KEY)) < RELOAD_ONCE_MS) return false;
  sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  location.reload();
  return true;
}

export function Later<M>({ of, children }: { of: LaterModule<M>; children: (m: M) => ReactNode }) {
  const [failed, setFailed] = useState(false);
  const [, loaded] = useReducer((n: number) => n + 1, 0);
  const module = of.now();
  useEffect(() => {
    if (module) return;
    let live = true;
    of.load().then(() => live && loaded(), () => live && !reloadForNewVersion() && setFailed(true));
    return () => void (live = false);
  }, [of, module]);
  useEffect(() => (failed ? onBackOnline(() => location.reload()) : undefined), [failed]);
  if (module) return children(module);
  if (!failed) return <Squiggle />;
  return (
    <div className="empty" role="alert">
      <strong>This page couldn’t load.</strong>
      <span>{isOnline() ? 'Check your connection and try again.' : 'You’re offline, and it isn’t saved on this device yet.'}</span>{' '}
      <button type="button" className="text-button" onClick={() => location.reload()}>Reload</button>
    </div>
  );
}
