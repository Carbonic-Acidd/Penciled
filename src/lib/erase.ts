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

/**
 * Undoing a quick add: an eraser scrubs the item off the calendar, back and forth with crumbs falling, then the gap
 * closes. Resolves once it's gone, ready for the delete; if the delete fails, call the returned restore().
 */
export async function eraseItem(id: string): Promise<() => void> {
  const els = itemElements(id);
  if (!els.length || matchMedia(REDUCED).matches) return () => {};
  const main = els[0];
  bringIntoView(main);
  const box = main.getBoundingClientRect();
  const line = (main.querySelector('.ink') ?? main).getBoundingClientRect();
  const y = line.top + line.height / 2;
  const ms = Math.min(1100, 600 + box.width * 1.4);

  // Scrub path: forward a stroke, back a little, forward again, from just before the left edge to past the right.
  // peak is how far it has rubbed so far: the rubbed part never comes back.
  const strokes = Math.max(4, Math.round(box.width / 45));
  const path: { p: number; at: number; peak: number }[] = [{ p: -0.08, at: 0, peak: -0.08 }];
  for (let i = 1; i <= strokes; i++) {
    const fwd = -0.08 + (1.2 * i) / strokes;
    path.push({ p: fwd, at: (i - 0.45) / strokes, peak: fwd });
    if (i < strokes) path.push({ p: fwd - 0.5 / strokes, at: i / strokes, peak: fwd });
  }
  path.push({ p: 1.12, at: 1, peak: 1.12 });

  const layer: HTMLElement[] = [];
  const sprite = document.createElement('span');
  sprite.className = 'eraser-sprite';
  sprite.innerHTML = ERASER_SVG;
  document.body.append(sprite);
  layer.push(sprite);
  const xAt = (p: number) => box.left + Math.min(1, Math.max(0, p)) * box.width;
  const anims: Animation[] = [sprite.animate(
    path.map(({ p, at }, i) => ({ offset: at, easing: 'ease-in-out', transform: `translate(${xAt(p) - TIP.x}px, ${y - TIP.y + (i % 2 ? -2 : 2)}px) rotate(${i % 2 ? 6 : -3}deg)` })),
    { duration: ms, fill: 'forwards' },
  )];

  // The edge holds while the eraser goes back over rubbed paper, and moves again once it reaches the edge.
  const edge = path.flatMap((pt, i) => {
    const prev = path[i - 1];
    const back = prev && prev.p < prev.peak;
    return back ? [{ at: prev.at + (pt.at - prev.at) * 0.4, peak: prev.peak }, pt] : [pt];
  });
  for (const el of els) {
    el.style.setProperty('-webkit-mask-image', MASK);
    el.style.setProperty('mask-image', MASK);
    el.style.setProperty('-webkit-mask-size', '300% 100%');
    el.style.setProperty('mask-size', '300% 100%');
    // Same per-stroke easing as the eraser, so the edge stays under it.
    anims.push(el.animate(edge.map(({ peak, at }) => ({ offset: at, easing: 'ease-in-out', maskPosition: maskAt(peak), webkitMaskPosition: maskAt(peak) })), { duration: ms, fill: 'forwards' }));
  }

  // Crumbs: a couple drop off at each turn of the stroke.
  const timers = path.slice(1, -1).map(({ p, at }) => setTimeout(() => {
    for (let k = 0; k < 2; k++) {
      const crumb = document.createElement('span');
      crumb.className = `eraser-crumb${Math.random() < 0.35 ? ' gray' : ''}`;
      document.body.append(crumb);
      layer.push(crumb);
      const x = xAt(p) + Math.random() * 10 - 2;
      crumb.animate(
        [
          { transform: `translate(${x}px, ${y + 2}px) rotate(0deg)`, opacity: 1 },
          { transform: `translate(${x + Math.random() * 24 - 12}px, ${y + 26 + Math.random() * 22}px) rotate(${Math.random() * 180}deg)`, opacity: 0 },
        ],
        { duration: 520 + Math.random() * 200, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)', fill: 'forwards' },
      ).finished.then(() => crumb.remove(), () => crumb.remove());
    }
  }, at * ms));

  await new Promise((r) => setTimeout(r, ms));
  sprite.animate({ opacity: [1, 0] }, { duration: 160, fill: 'forwards' }).finished.then(() => sprite.remove(), () => sprite.remove());

  // Close the gap so the list doesn't jump when the row goes; absolutely placed blocks just stay rubbed out.
  for (const el of els) {
    if (getComputedStyle(el).position === 'absolute') continue;
    anims.push(el.animate(
      [{ height: `${el.offsetHeight}px` }, { height: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', borderTopWidth: '0px' }],
      { duration: 220, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' },
    ));
  }
  await new Promise((r) => setTimeout(r, 220));

  return () => {
    timers.forEach(clearTimeout);
    anims.forEach((a) => a.cancel());
    layer.forEach((n) => n.remove());
    for (const el of els) for (const p of MASK_PROPS) el.style.removeProperty(p);
  };
}
