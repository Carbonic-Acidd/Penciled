import { flushSync } from 'react-dom';
import { isOnline } from './online';
import { reducedMotion } from './use-media-query';

let latest: ViewTransition | null = null;

export function shadeTheme(theme: 'light' | 'dark', change: () => void): void {
  const root = document.documentElement;
  const wanted = root.dataset.shading ?? root.dataset.theme;
  if (wanted === theme || !isOnline() || reducedMotion() || !('startViewTransition' in document)) return change();
  root.dataset.shading = theme;
  const turn = document.startViewTransition(() => flushSync(change));
  latest = turn;
  const skip = () => turn.skipTransition();
  window.addEventListener('pointerdown', skip);
  turn.ready.catch(() => {});
  void turn.finished.finally(() => {
    window.removeEventListener('pointerdown', skip);
    if (latest === turn) delete root.dataset.shading;
  });
}
