import { registerSW } from 'virtual:pwa-register';
import { hasUnsavedChanges } from '../lib/router';

const HOUR = 60 * 60 * 1000;

/** Something the user is in the middle of: a reload would lose it. */
function busy(): boolean {
  return hasUnsavedChanges()
    || !!document.querySelector('.modal-backdrop, .toast, .fly-stroke, [aria-busy="true"]')
    || !!document.activeElement?.closest('input, textarea, select, [contenteditable]');
}

/**
 * A new deploy reloads the app by itself: at once if nothing is in progress, otherwise as soon as it's out of sight
 * (unless a form has unsaved changes) or the user is done (a sheet closed, a form saved, the notifications gone). New
 * versions are looked for when the app comes back into view and every hour while it stays open.
 */
export function startAutoUpdate(): void {
  let waiting = false;
  const apply = () => {
    if (waiting && !hasUnsavedChanges() && (document.visibilityState === 'hidden' || !busy())) void update(true);
  };
  const update = registerSW({
    immediate: true,
    onNeedRefresh() {
      waiting = true;
      apply();
      // Busy now: try again every few seconds until the moment is right.
      const retry = setInterval(() => (waiting ? apply() : clearInterval(retry)), 5000);
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      setInterval(() => void reg.update(), HOUR);
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void reg.update());
    },
  });
  document.addEventListener('visibilitychange', apply);
}
