import { registerSW } from 'virtual:pwa-register';
import { hasUnsavedChanges } from '../lib/router';

const HOUR = 60 * 60 * 1000;

/** Something the user is in the middle of: a reload would lose it. */
function busy(): boolean {
  return hasUnsavedChanges()
    || !!document.querySelector('.modal-backdrop, .toast, .fly-stroke, [aria-busy="true"], input[type="file"]:disabled, [data-unsaved]')
    || [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type="checkbox"]), textarea')].some((field) => field.value)
    || !!document.activeElement?.closest('input, textarea, select, [contenteditable]');
}

export function startAutoUpdate(): void {
  let nextStep: (() => void) | null = null;
  const continueOutOfSight = () => {
    if (document.visibilityState === 'hidden' && !busy()) nextStep?.();
  };
  const activate = registerSW({
    immediate: true,
    onNeedRefresh() {
      nextStep = () => void activate();
      continueOutOfSight();
    },
    onNeedReload() {
      nextStep = () => location.reload();
      continueOutOfSight();
    },
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      setInterval(() => void reg.update(), HOUR);
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void reg.update());
    },
  });
  document.addEventListener('visibilitychange', continueOutOfSight);
}
