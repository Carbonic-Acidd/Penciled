// Phone: the yellow + button and the add sheet's × are one button. Opening, the sheet slides up and the + spins up
// from its spot, overshoots the sheet's corner and bounces into place as the ×; closing, it spins back to a + and drops
// onto its spot with a little hop, then the sheet is gone and the real + is there. The × lives inside the sheet, so each
// frame of its path is its place on screen minus where the sliding sheet has carried it.

const OPEN_MS = 640;
const OPEN_SLIDE_MS = 420;
const CLOSE_MS = 600;
const CLOSE_SLIDE_MS = 300;
const STEPS = 36;
// The close icon is a ×; turned back 315° (almost a full spin) it is a + again.
const SPUN = -315;

const clamp = (t: number) => Math.min(1, Math.max(0, t));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeIn = (t: number) => t ** 2;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
// 0 → 1 with one clear overshoot (about 24%) and a small second one, settled by t = 1.
const spring = (t: number) => (t >= 1 ? 1 : 1 - Math.exp(-5 * t) * Math.cos(11 * t));
// Falls to the spot by t = 0.5, then two small hops (in px above the spot).
const hop = (t: number) => (t < 0.5 ? 0 : t < 0.8 ? 16 * Math.sin((Math.PI * (t - 0.5)) / 0.3) : 5 * Math.sin((Math.PI * (t - 0.8)) / 0.2));

let leaving: { animations: Animation[]; done: Promise<void> } | null = null;

function parts() {
  const sheet = document.querySelector<HTMLElement>('.modal.add-sheet');
  const close = sheet?.querySelector<HTMLElement>('.modal-head .close');
  const icon = close?.querySelector<SVGElement>('svg');
  const backdrop = sheet?.parentElement;
  if (!sheet || !close || !icon || !backdrop || matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  return { sheet, close, icon, backdrop };
}

/** How far the + is from the ×'s resting place, and how far the sheet must slide to leave the screen. */
function measure(fab: DOMRect, sheet: HTMLElement, close: HTMLElement) {
  const c = close.getBoundingClientRect();
  return {
    drop: innerHeight - sheet.getBoundingClientRect().top,
    dx: fab.left + fab.width / 2 - (c.left + c.width / 2),
    dy: fab.top + fab.height / 2 - (c.top + c.height / 2),
    scale: fab.width / c.width,
  };
}

const frames = (f: (t: number) => Keyframe) => Array.from({ length: STEPS + 1 }, (_, i) => f(i / STEPS));

export function morphOpen(fab: DOMRect) {
  const p = parts();
  if (!p) return;
  const { drop, dx, dy, scale } = measure(fab, p.sheet, p.close);
  const slide = (t: number) => drop * (1 - easeOut(clamp((t * OPEN_MS) / OPEN_SLIDE_MS)));
  const timing = { duration: OPEN_MS, easing: 'linear' };
  p.sheet.animate(frames((t) => ({ transform: `translateY(${slide(t)}px)` })), timing);
  p.close.animate(frames((t) => {
    const k = spring(t);
    const x = dx * (1 - easeOut(clamp(t * 1.6)));
    const y = dy * (1 - k) - slide(t);
    return { transform: `translate(${x}px, ${y}px) scale(${scale + (1 - scale) * k})` };
  }), timing);
  p.icon.animate(frames((t) => ({ transform: `rotate(${SPUN * (1 - spring(t))}deg)` })), timing);
}

/** Resolves once the + has landed (at once without the sheet or with reduced motion); rejects if cancelled. */
export function morphClose(fab: DOMRect): Promise<void> {
  if (leaving) return leaving.done;
  const p = parts();
  if (!p) return Promise.resolve();
  if (p.sheet.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  const { drop, dx, dy, scale } = measure(fab, p.sheet, p.close);
  const slide = (t: number) => drop * easeIn(clamp((t * CLOSE_MS) / CLOSE_SLIDE_MS));
  const timing = { duration: CLOSE_MS, easing: 'linear', fill: 'forwards' as const };
  const animations = [
    p.sheet.animate(frames((t) => ({ transform: `translateY(${slide(t)}px)` })), timing),
    p.close.animate(frames((t) => {
      const fall = clamp(t / 0.5);
      const x = dx * easeInOut(fall);
      const y = dy * easeIn(fall) - hop(t) - slide(t);
      return { transform: `translate(${x}px, ${y}px) scale(${1 + (scale - 1) * easeOut(fall)})` };
    }), timing),
    p.icon.animate(frames((t) => ({ transform: `rotate(${SPUN * easeOut(clamp(t / 0.55))}deg)` })), timing),
    p.backdrop.animate([{}, { backgroundColor: 'transparent' }], { duration: CLOSE_SLIDE_MS, fill: 'forwards' }),
  ];
  const done = animations[0].finished.then(() => undefined).finally(() => (leaving = null));
  leaving = { animations, done };
  return done;
}

/** The sheet is wanted again (a failed add brings it back): stop a close that is still running. */
export function cancelMorphClose() {
  leaving?.animations.forEach((a) => a.cancel());
}
