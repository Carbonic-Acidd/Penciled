const REDUCED = '(prefers-reduced-motion: reduce)';

/**
 * Eraser swipe: wipes `el` out with a pink band (the .erasing class), resolving when it's gone so the caller can
 * remove the data. Resolves at once with reduced motion or no element. Never rejects.
 * If removing then fails, call el.classList.remove('erasing') to bring the row back.
 */
export function erase(el: Element | null | undefined): Promise<void> {
  if (!el || matchMedia(REDUCED).matches) return Promise.resolve();
  el.classList.add('erasing');
  // A timeout, not animationend: a hidden tab or a missed event must never leave the row stuck.
  return new Promise((resolve) => setTimeout(resolve, 260));
}
