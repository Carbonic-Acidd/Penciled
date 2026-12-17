import { bringIntoView, itemElements } from './land';
import { settleNextRedraw } from './settle';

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
const SET_DOWN_MS = 110;
const LIFT_MS = 260;
const CLOSE_MS = 380;
// Each pass eases in and out, so the eraser slows into every turn like a hand does.
const STROKE_EASE = 'cubic-bezier(0.37, 0, 0.63, 1)';
const CLOSE_EASE = 'cubic-bezier(0.32, 0, 0.15, 1)';

type Box = { left: number; top: number; right: number; bottom: number };
export type ScrubPoint = { t: number; x: number; y: number };
export type Scrub = { points: ScrubPoint[]; end: number; across: boolean };

/**
 * Where the eraser goes: back and forth over what's written in the item (`text`, inside `box`), not a wide row's
 * empty right side. One line gets three quick passes; something taller is scrubbed in a zigzag from top to bottom
 * (a whole hour-grid block, background and all, when `block`). points[0] is where it sets down; `end` is when it
 * finishes, in ms.
 */
export function scrubPlan(box: Box, text: Box, block: boolean): Scrub {
  const area = block ? { left: box.left, right: box.right, top: box.top + 9, bottom: box.bottom - 9 } : text;
  const x0 = Math.max(box.left + 4, area.left - 2);
  const x1 = Math.min(box.right - 4, Math.max(x0 + 28, area.right + 6));
  const tall = area.bottom - area.top > 30;
  const mid = (text.top + text.bottom) / 2;
  const [y0, y1] = tall ? [area.top + 4, area.bottom - 4] : [mid, mid];
  const strokes = tall ? Math.min(7, Math.max(4, Math.round((y1 - y0) / 12) + 2)) : 3;
  // Wider passes take longer, but the whole scrub stays under a second.
  const each = Math.min(900 / strokes, Math.max(130, 85 + (x1 - x0) * 0.45));
  const points: ScrubPoint[] = [];
  for (let i = 0; i <= strokes; i++) {
    points.push({ t: SET_DOWN_MS + i * each, x: i % 2 ? x1 : x0, y: y0 + ((y1 - y0) * i) / strokes });
  }
  return { points, end: SET_DOWN_MS + strokes * each, across: !tall };
}

/** The part of el that has text in it (skipping screen-reader-only text), or el's own box if none. */
function textBox(el: HTMLElement): Box {
  const out = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.textContent?.trim() || n.parentElement?.closest('.sr-only')) continue;
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    out.left = Math.min(out.left, r.left);
    out.top = Math.min(out.top, r.top);
    out.right = Math.max(out.right, r.right);
    out.bottom = Math.max(out.bottom, r.bottom);
  }
  return out.left === Infinity ? el.getBoundingClientRect() : out;
}

// The rubbed-out edge: a mask 3× the element's size whose short soft edge sits at progress p (0 = start, 1 = end):
// behind it only a faint smear (RESIDUE) is left, ahead of it the item is still solid.
const mask = (deg: number, residue: number) => `linear-gradient(${deg}deg, rgb(0 0 0 / ${residue}) 0 46%, #000 49%)`;
const maskAt = (p: number) => `${(0.71 - p / 2) * 100}%`;
const MASK_PROPS = ['-webkit-mask-image', 'mask-image', '-webkit-mask-size', 'mask-size'];

/**
 * Undoing a quick add: an eraser sets down on the item and scrubs it out in a few quick passes, back and forth like a
 * hand would (the first pass takes most of it, the rest clean up the smear), shedding crumbs at each turn, then lifts
 * away as the gap closes. Other places the item shows (a month bar, the Due soon row) fade and close with it, and the
 * lists around it settle smoothly once the calendar redraws without it.
 * Resolves once it's gone, ready for the delete; if the delete fails, call the returned restore().
 */
export async function eraseItem(id: string): Promise<() => void> {
  const els = itemElements(id);
  if (!els.length || matchMedia(REDUCED).matches) return () => {};
  const main = els[0];
  // An hour-grid block can sit under the grid's sticky day headings; its scroll-margin keeps it clear of them.
  if (main.matches('.hg-block')) main.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  else bringIntoView(main);
  const box = main.getBoundingClientRect();
  const block = getComputedStyle(main).position === 'absolute' && box.height > 40;
  const { points, end, across } = scrubPlan(box, textBox(main), block);
  const total = end + LIFT_MS;
  const last = points[points.length - 1];
  const rightward = points.length % 2 === 0; // the last pass ran left to right

  const timers: ReturnType<typeof setTimeout>[] = [];
  const layer: HTMLElement[] = [];
  const anims: Animation[] = [];

  // The eraser: comes down onto the paper, scrubs, then carries its last pass's speed into a lift (up, tilting back,
  // growing a little as it comes toward you, fading).
  const sprite = document.createElement('span');
  sprite.className = 'eraser-sprite';
  sprite.innerHTML = ERASER_SVG;
  document.body.append(sprite);
  layer.push(sprite);
  const at = (x: number, y: number, deg: number, scale = 1) => `translate(${x - TIP.x}px, ${y - TIP.y}px) rotate(${deg}deg) scale(${scale})`;
  // It leans one way going right and the other going left, so it rocks as it scrubs.
  const lean = (i: number) => (i === 0 ? -6 : i % 2 ? -11 : 1);
  const spriteFrames: Keyframe[] = [
    { offset: 0, transform: at(points[0].x - 12, points[0].y - 20, -16, 1.12), opacity: 0, easing: 'cubic-bezier(0.3, 0, 0.4, 1)' },
    ...points.map((p, i): Keyframe => ({
      offset: p.t / total, transform: at(p.x, p.y, lean(i)), opacity: 1,
      easing: i < points.length - 1 ? STROKE_EASE : 'cubic-bezier(0.25, 0.6, 0.4, 1)',
    })),
    { offset: 1, transform: at(last.x + (rightward ? 30 : -30), last.y - 26, rightward ? -20 : 8, 1.12), opacity: 0 },
  ];
  const lift = sprite.animate(spriteFrames, { duration: total, fill: 'forwards' });
  lift.finished.then(() => sprite.remove(), () => sprite.remove());
  anims.push(lift);

  // The item rubs out under it. On one line, the first pass wipes it to a smear left to right and the next two clean
  // that up; something taller is rubbed out top to bottom as the zigzag goes down, then the last smear goes.
  const span = across ? box.width : box.height;
  const edgeAt = (p: ScrubPoint) => (across ? p.x + 16 - box.left : p.y + 10 - box.top) / span;
  main.style.setProperty('-webkit-mask-image', mask(across ? 90 : 180, across ? 0.3 : 0.2));
  main.style.setProperty('mask-image', mask(across ? 90 : 180, across ? 0.3 : 0.2));
  main.style.setProperty('-webkit-mask-size', across ? '300% 100%' : '100% 300%');
  main.style.setProperty('mask-size', across ? '300% 100%' : '100% 300%');
  const pos = (p: number) => (across ? `${maskAt(p)} 0` : `0 ${maskAt(p)}`);
  const wiped = across ? points.slice(0, 2) : points;
  const start = edgeAt(points[0]) - 0.12;
  const maskFrames: Keyframe[] = [
    { offset: 0, maskPosition: pos(start), webkitMaskPosition: pos(start) },
    ...wiped.map((p, i): Keyframe => {
      const e = i === 0 ? start : edgeAt(p);
      return { offset: p.t / end, maskPosition: pos(e), webkitMaskPosition: pos(e), easing: STROKE_EASE };
    }),
  ];
  if (maskFrames[maskFrames.length - 1].offset !== 1) maskFrames.push({ ...maskFrames[maskFrames.length - 1], offset: 1 });
  anims.push(main.animate(maskFrames, { duration: end, fill: 'forwards' }));
  const smear = across
    ? [{ offset: 0, opacity: 1 }, { offset: points[1].t / end, opacity: 1, easing: STROKE_EASE }, { offset: points[2].t / end, opacity: 0.45, easing: STROKE_EASE }, { offset: 1, opacity: 0 }]
    : [{ offset: 0, opacity: 1 }, { offset: points[points.length - 2].t / end, opacity: 1, easing: STROKE_EASE }, { offset: 1, opacity: 0 }];
  anims.push(main.animate(smear, { duration: end, fill: 'forwards' }));
  // Its other places fade along with it.
  for (const el of els.slice(1)) {
    anims.push(el.animate([{ offset: 0, opacity: 1 }, { offset: points[0].t / end, opacity: 1, easing: 'ease-in-out' }, { offset: 1, opacity: 0 }], { duration: end, fill: 'forwards' }));
  }

  // Crumbs flick off at every turn, and a few drop as it lifts.
  const crumb = (x: number, y: number, dir: number, gray: boolean) => {
    const c = document.createElement('span');
    c.className = `eraser-crumb${gray ? ' gray' : ''}`;
    document.body.append(c);
    layer.push(c);
    c.animate(
      [
        { transform: `translate(${x}px, ${y}px) rotate(0deg)`, opacity: 1 },
        { transform: `translate(${x + dir * (6 + Math.random() * 16)}px, ${y + 22 + Math.random() * 24}px) rotate(${Math.random() * 200}deg)`, opacity: 0 },
      ],
      { duration: 480 + Math.random() * 220, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)', fill: 'forwards' },
    ).finished.then(() => c.remove(), () => c.remove());
  };
  points.forEach((p, i) => {
    if (i === 0) return;
    const dir = i % 2 ? 1 : -1;
    timers.push(setTimeout(() => {
      crumb(p.x + dir * 4, p.y + 2, dir, i % 3 === 0);
      if (i === points.length - 1) crumb(p.x, p.y + 3, dir, false);
    }, p.t - 30));
  });

  // As it lifts, the gap closes behind it (min-height too, or rows with one would never shut). Absolutely placed
  // hour-grid blocks just stay rubbed out; their neighbours slide over once the grid redraws.
  const shutAt = end - 40;
  timers.push(setTimeout(() => {
    for (const el of els) {
      const cs = getComputedStyle(el);
      if (cs.position === 'absolute') continue;
      anims.push(el.animate(
        [
          { height: `${el.offsetHeight}px`, minHeight: cs.minHeight },
          { height: '0px', minHeight: '0px', paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', borderTopWidth: '0px' },
        ],
        { duration: CLOSE_MS, easing: CLOSE_EASE, fill: 'forwards' },
      ));
    }
  }, shutAt));

  await new Promise((r) => setTimeout(r, Math.max(total, shutAt + CLOSE_MS)));
  // From here the delete and redraw take over: what changes size around the gap closes smoothly instead of jumping.
  const stopSettling = settleNextRedraw();

  return () => {
    stopSettling();
    timers.forEach(clearTimeout);
    anims.forEach((a) => a.cancel());
    layer.forEach((n) => n.remove());
    for (const p of MASK_PROPS) main.style.removeProperty(p);
  };
}
