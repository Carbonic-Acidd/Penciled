const REDUCED = '(prefers-reduced-motion: reduce)';
const ERASER_MS = 480;

// The logo's pencil end (charcoal outline, gray ferrule, pink tip), tilted up and to the right; the tip is the
// bottom-left corner of the box, which CSS puts on the line being erased.
const ERASER_SVG = '<svg viewBox="0 0 40 26" aria-hidden="true"><g transform="rotate(-32 6 20)"><rect x="1" y="14" width="34" height="11" rx="3" fill="#343434"/><rect x="3" y="16" width="11" height="7" rx="2" fill="#F09A92"/><rect x="16" y="16" width="7" height="7" fill="#919191"/><rect x="23" y="16" width="10" height="7" fill="#FCD056"/></g></svg>';

/**
 * Eraser swipe: wipes `el` out with a pink band (the .erasing class), resolving when it's gone so the caller can
 * remove the data. Resolves at once with reduced motion or no element. Never rejects.
 * With `eraser`, a pencil eraser rubs across instead, its tip on the middle of `at` (default: `el`) — used for
 * undoing a quick add. If removing then fails, call el.classList.remove('erasing') to bring the row back.
 */
export function erase(el: Element | null | undefined, opts: { eraser?: boolean; at?: Element | null } = {}): Promise<void> {
  if (!el || matchMedia(REDUCED).matches) return Promise.resolve();
  let sprite: HTMLElement | null = null;
  if (opts.eraser) {
    const box = el.getBoundingClientRect();
    const target = (opts.at ?? el).getBoundingClientRect();
    // A fixed track over the element, outside it, so a small chip or a clipped row never cuts the eraser off.
    sprite = document.createElement('span');
    sprite.className = 'eraser-track';
    sprite.innerHTML = `<span class="eraser-sprite">${ERASER_SVG}</span>`;
    Object.assign(sprite.style, { left: `${box.left}px`, width: `${box.width}px`, top: `${target.top + target.height / 2}px` });
    el.classList.add('with-eraser');
    document.body.append(sprite);
  }
  el.classList.add('erasing');
  // A timeout, not animationend: a hidden tab or a missed event must never leave the row stuck.
  return new Promise((resolve) => setTimeout(() => (sprite?.remove(), resolve()), opts.eraser ? ERASER_MS : 260));
}
