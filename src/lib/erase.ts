import { bringIntoView, itemElements } from './land';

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

// A pink rubber eraser (charcoal outline, cream sleeve, worn darker edge); its contact point is TIP in this box.
const ERASER_SVG = '<svg viewBox="0 0 50 30" aria-hidden="true"><g transform="rotate(-22 5 24)"><rect x="3" y="10" width="44" height="16" rx="4" fill="#F09A92" stroke="#343434" stroke-width="2"/><rect x="27" y="10" width="20" height="16" rx="4" fill="#fcf8ec" stroke="#343434" stroke-width="2"/><path d="M27 10v16" stroke="#343434" stroke-width="2"/><path d="M6 13h17" stroke="#fff" stroke-opacity=".55" stroke-width="2.5" stroke-linecap="round"/><path d="M4 22.5c1 2 3 2.5 6 2.5h12" stroke="#c96f67" stroke-width="2" stroke-linecap="round" fill="none"/></g></svg>';
const TIP = { x: 5, y: 24 };
// The rubbed-out edge: a mask 3× the element's width, slid so its short soft edge is centred on the eraser at progress p
// (0 = left edge, 1 = right edge): clear from p − 0.04, solid from p + 0.05.
const MASK = 'linear-gradient(90deg, transparent 0 46%, #000 49%)';
const maskAt = (p: number) => `${(0.71 - p / 2) * 100}% 0`;
const MASK_PROPS = ['-webkit-mask-image', 'mask-image', '-webkit-mask-size', 'mask-size'];
const CLOSE_MS = 340;
const LIFT_MS = 300;

/**
 * Undoing a quick add: an eraser wipes the item off the calendar in one swipe, and the gap shuts behind it.
 * Resolves once it's gone, ready for the delete; if the delete fails, call the returned restore().
 */
export async function eraseItem(id: string): Promise<() => void> {
  const els = itemElements(id);
  if (!els.length || matchMedia(REDUCED).matches) return () => {};
  const main = els[0];
  bringIntoView(main);
  const box = main.getBoundingClientRect();
  const line = (main.querySelector('.ink') ?? main).getBoundingClientRect();
  const y = line.top + line.height / 2;
  const ms = Math.min(650, 350 + box.width * 0.6);
  // One even swipe from just before the left edge to past the right. The eraser and the rubbed-out edge share one
  // easing, so the edge stays under it; it still has some speed at the end, which carries it into the lift-off.
  const ease = 'cubic-bezier(0.45, 0, 0.7, 0.75)';
  const [start, end] = [-0.08, 1.12];
  const xAt = (p: number) => box.left + p * box.width;
  const at = (p: number) => `translate(${xAt(p) - TIP.x}px, ${y - TIP.y}px) rotate(-3deg)`;

  const layer: HTMLElement[] = [];
  const sprite = document.createElement('span');
  sprite.className = 'eraser-sprite';
  sprite.innerHTML = ERASER_SVG;
  document.body.append(sprite);
  layer.push(sprite);
  // Then it lifts off the paper: on to the right and up, tilting back and growing a little as it comes toward you, fading.
  const swipe = ms / (ms + LIFT_MS);
  const lifted = `translate(${xAt(end) + 30 - TIP.x}px, ${y - TIP.y - 24}px) rotate(-16deg) scale(1.12)`;
  const anims: Animation[] = [sprite.animate([
    { offset: 0, transform: at(start), opacity: 1, easing: ease },
    { offset: swipe, transform: at(end), opacity: 1, easing: 'cubic-bezier(0.25, 0.6, 0.4, 1)' },
    { offset: 1, transform: lifted, opacity: 0 },
  ], { duration: ms + LIFT_MS, fill: 'forwards' })];
  anims[0].finished.then(() => sprite.remove(), () => sprite.remove());
  for (const el of els) {
    el.style.setProperty('-webkit-mask-image', MASK);
    el.style.setProperty('mask-image', MASK);
    el.style.setProperty('-webkit-mask-size', '300% 100%');
    el.style.setProperty('mask-size', '300% 100%');
    anims.push(el.animate(
      { maskPosition: [maskAt(start), maskAt(end)], webkitMaskPosition: [maskAt(start), maskAt(end)] },
      { duration: ms, easing: ease, fill: 'forwards' },
    ));
  }

  // A few crumbs drop off as it leaves the right edge.
  const crumbs = setTimeout(() => {
    for (let k = 0; k < 3; k++) {
      const crumb = document.createElement('span');
      crumb.className = `eraser-crumb${k === 2 ? ' gray' : ''}`;
      document.body.append(crumb);
      layer.push(crumb);
      const x = xAt(1) + Math.random() * 10 - 6;
      crumb.animate(
        [
          { transform: `translate(${x}px, ${y + 2}px) rotate(0deg)`, opacity: 1 },
          { transform: `translate(${x + Math.random() * 24 - 12}px, ${y + 26 + Math.random() * 22}px) rotate(${Math.random() * 180}deg)`, opacity: 0 },
        ],
        { duration: 520 + Math.random() * 200, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)', fill: 'forwards' },
      ).finished.then(() => crumb.remove(), () => crumb.remove());
    }
  }, ms * 0.9);

  // The gap starts shutting while the eraser finishes, so the list closes up behind it instead of jumping after.
  // Absolutely placed blocks just stay rubbed out.
  const shutAt = ms * 0.65;
  const shut = setTimeout(() => {
    for (const el of els) {
      if (getComputedStyle(el).position === 'absolute') continue;
      anims.push(el.animate(
        [{ height: `${el.offsetHeight}px` }, { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', borderTopWidth: '0px' }],
        { duration: CLOSE_MS, easing: 'cubic-bezier(0.45, 0, 0.25, 1)', fill: 'forwards' },
      ));
    }
  }, shutAt);

  await new Promise((r) => setTimeout(r, shutAt + CLOSE_MS));

  return () => {
    clearTimeout(crumbs);
    clearTimeout(shut);
    anims.forEach((a) => a.cancel());
    layer.forEach((n) => n.remove());
    for (const el of els) for (const p of MASK_PROPS) el.style.removeProperty(p);
  };
}
