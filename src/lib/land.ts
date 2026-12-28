import { reducedMotion } from './use-media-query';

// Phone month marks: no text, so they pop instead of getting the highlighter.
const MARK = '.bar, .dot, .diamond';
const FLIGHT_MS = 560;
// Flight plus drawing the item in: the last stretch slows down so the build-up along the item can be seen.
const DRAW_MS = 820;
const TRAVEL_MS = 600;

type Spot = Pick<Element, 'getBoundingClientRect'>;
class Slot implements Spot {
  constructor(readonly box: DOMRect) {}
  getBoundingClientRect() {
    return this.box;
  }
}

const isSameSpot = (a: DOMRect, b: DOMRect) => Math.abs(a.left - b.left) < 4 && Math.abs(a.top - b.top) < 4;

export function slotOf(key: string): () => Slot | null {
  const item = [...document.querySelectorAll<HTMLElement>(`[data-item-key="${CSS.escape(key)}"]`)].find((el) => !el.closest('.modal, .toast') && el.getClientRects().length > 0);
  const day = item?.closest('.month-cell, .hg-col, .agenda-day');
  if (!item || !day) return () => null;
  const [was, around] = [item.getBoundingClientRect(), day.getBoundingClientRect()];
  return () => {
    if (!day.isConnected) return null;
    const now = day.getBoundingClientRect();
    const box = new DOMRect(now.left + was.left - around.left, now.top + was.top - around.top, was.width, was.height);
    return box.bottom > 0 && box.top < window.innerHeight ? new Slot(box) : null;
  };
}

/** Where an item shows on the calendar (outside sheets and toasts): text versions first, then its Due soon row, then marks. */
export function itemElements(id: string): HTMLElement[] {
  const all = [...document.querySelectorAll<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`)]
    .filter((el) => !el.closest('.modal, .toast') && el.getClientRects().length > 0);
  const due = (el: HTMLElement) => !!el.closest('.due');
  return [...all.filter((el) => !el.matches(MARK) && !due(el)), ...all.filter(due), ...all.filter((el) => el.matches(MARK))];
}

/** Scrolls el into view (at once by default) if it's off screen or under the toast and tab bar. */
export function bringIntoView(el: HTMLElement, behavior: ScrollBehavior = 'instant'): void {
  const r = el.getBoundingClientRect();
  if (r.top < 0 || r.bottom > window.innerHeight - 140) el.scrollIntoView({ block: 'center', behavior });
}

function waitFor<T>(find: () => T | undefined, ms: number): Promise<T | undefined> {
  const end = performance.now() + ms;
  return new Promise((resolve) => {
    const tick = () => {
      const found = find();
      if (found || performance.now() > end) resolve(found);
      else requestAnimationFrame(tick);
    };
    tick();
  });
}

/**
 * A just-added item: once the calendar has redrawn with it, a short pencil stroke in its color leaves the + (`from`),
 * runs a smooth curve and comes in flat. Into a chip, block or row it keeps going left to right without stopping,
 * drawing the item in behind its tip. Into the phone month's mark it thickens into the bar, and the agenda row below
 * gets the highlighter wash (as does any item with reduced motion). `onLaunch` runs as the stroke leaves.
 * Returns the item's color, or '' if it never showed (another page, or it didn't load in time).
 */
export async function landItem(id: string, from: () => Spot | null, onLaunch: () => void): Promise<string> {
  const els = await waitFor(() => { const e = itemElements(id); return e.length ? e : undefined; }, 2500);
  onLaunch();
  if (!els) return '';
  const mark = els.find((el) => el.matches(MARK));
  const text = els.find((el) => !el.matches(MARK));
  const target = mark ?? text!;
  const color = getComputedStyle(target).getPropertyValue('--c').trim();
  bringIntoView(target);
  const start = from();
  const stays = start instanceof Slot && isSameSpot(start.box, target.getBoundingClientRect());
  const reduced = reducedMotion() || stays;
  if (!reduced) {
    await (mark ? strokeInto(target, color, start) : drawInto(target, color, start));
    if (mark) target.animate({ transform: ['scale(1.25, 2.4)', 'none'] }, { duration: 360, easing: 'cubic-bezier(0.3, 1.5, 0.5, 1)' });
  }
  // Phone month: the stroke became the bar in the grid; the agenda row below is what it jumps you to.
  if (text && (mark || reduced)) {
    if (text !== target) bringIntoView(text, 'smooth');
    wash(text);
  }
  return color;
}

const NS = 'http://www.w3.org/2000/svg';

/** The flight from the + to (x, y): leaves upward on a phone (it sits low), rightward from the laptop sidebar, then comes in flat from the left. */
function flight(from: Spot | null, x: number, y: number): string {
  const f = from?.getBoundingClientRect();
  if (f && from instanceof Slot) {
    const [left, top] = [f.left + f.width / 2, f.top + f.height / 2];
    const lift = 24 + Math.min(70, Math.hypot(x - left, y - top) / 5);
    return `M${left} ${top} C${left + (x - left) * 0.3} ${Math.max(14, Math.min(top, y) - lift)} ${Math.max(14, x - 80)} ${y} ${x} ${y}`;
  }
  const sx = f ? f.left + f.width / 2 : window.innerWidth / 2;
  const sy = f ? f.top + f.height / 2 : window.innerHeight - 80;
  const c1 = sy > window.innerHeight / 2 ? `${sx} ${sy - 170}` : `${sx + 140} ${sy}`;
  return `M${sx} ${sy} C${c1} ${Math.max(14, x - 110)} ${y} ${x} ${y}`;
}

/** The pencil line along path d, on top of the page: a graphite smudge behind, a charcoal core so yellow reads on cream, the item's color on top. */
function pencil(d: string, color: string) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'fly-stroke');
  svg.innerHTML = '<path class="smudge"/><path class="core"/><path class="lead"/>';
  const [smudge, core, lead] = [...svg.querySelectorAll('path')];
  for (const p of [smudge, core, lead]) p.setAttribute('d', d);
  lead.style.stroke = color || 'var(--accent)';
  document.body.append(svg);
  return { svg, smudge, core, lead, total: lead.getTotalLength(), len: 64 };
}

async function lift(svg: SVGSVGElement, ms: number) {
  await svg.animate({ opacity: [1, 0] }, { duration: ms, fill: 'forwards' }).finished.catch(() => {});
  svg.remove();
}

/**
 * Into a chip, block or row: the stroke flies in and slides into the item's left edge, and from there the item itself
 * is what moves across: it's drawn in left to right at the line's speed, slowing as it goes, done as it reaches the
 * right edge. The line runs on along the item to keep the timing, but is hidden over it (an even-odd clip with a hole
 * where the item is), so only the item shows.
 */
async function drawInto(target: HTMLElement, color: string, from: Spot | null) {
  const to = target.getBoundingClientRect();
  const y = to.top + to.height / 2;
  const { svg, smudge, core, lead, total, len } = pencil(flight(from, to.left, y) + ` L${to.right} ${y}`, color);
  const before = total - to.width; // path length up to the item's left edge
  svg.style.clipPath = `path(evenodd, "M0 0H${innerWidth}V${innerHeight}H0Z M${to.left} ${to.top - 6}H${to.right + 8}V${to.bottom + 6}H${to.left}Z")`;
  const opts: KeyframeAnimationOptions = { duration: from instanceof Slot ? TRAVEL_MS : DRAW_MS, easing: 'cubic-bezier(0.35, 0, 0.25, 1)', fill: 'forwards' };
  for (const [p, l] of [[smudge, len * 1.7], [core, len]] as const) p.animate({ strokeDasharray: [`${l} 9999`, `${l} 9999`], strokeDashoffset: [l, l - total] }, opts);
  const head = lead.animate({ strokeDasharray: [`${len} 9999`, `${len} 9999`], strokeDashoffset: [len, len - total] }, opts);
  target.style.clipPath = 'inset(0 100% 0 0)';
  const follow = () => {
    const s = len - parseFloat(getComputedStyle(lead).strokeDashoffset);
    target.style.clipPath = `inset(0 ${100 - Math.min(1, Math.max(0, (s - before) / to.width)) * 100}% 0 0)`;
    if (head.playState === 'running') requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
  await head.finished.catch(() => {});
  target.style.removeProperty('clip-path');
  await lift(svg, 160);
}

/** Into a phone month mark: the stroke runs along the bar (a dot or diamond is a zero-length stroke) and thickens into it. */
async function strokeInto(target: HTMLElement, color: string, from: Spot | null) {
  const to = target.getBoundingClientRect();
  // The stroke runs between its round caps' centers.
  const round = target.matches('.dot, .diamond');
  const thick = Math.min(to.height, 14);
  const y = to.top + to.height / 2;
  const x1 = round ? to.left + to.width / 2 : to.right - thick / 2;
  const x0 = round ? x1 - 24 : to.left + thick / 2;
  const run = round ? 0.01 : Math.max(0.01, x1 - x0);
  const { svg, smudge, core, lead, total, len } = pencil(flight(from, x0, y) + ` L${x1} ${y}`, color);
  // The head reaches the bar's end at 78%; then the tail catches up to the bar's length as the stroke thickens.
  const ease = 'cubic-bezier(0.45, 0, 0.2, 1)';
  const dash = (p: SVGPathElement, l: number, end: Keyframe, last: Keyframe) => p.animate([
    { strokeDasharray: `${l} 9999`, strokeDashoffset: l, easing: ease },
    { strokeDasharray: `${l} 9999`, strokeDashoffset: l - total, offset: 0.78, easing: 'ease-out', ...end },
    { strokeDasharray: `${run} 9999`, strokeDashoffset: run - total, ...last },
  ], { duration: FLIGHT_MS, fill: 'forwards' });
  const hide = target.animate({ opacity: [0, 0] }, { duration: FLIGHT_MS });
  dash(smudge, len * 1.7, { opacity: 0.4 }, { opacity: 0 });
  dash(core, len, { opacity: 1 }, { opacity: 0 });
  await dash(lead, len, { strokeWidth: '3px' }, { strokeWidth: `${round ? 7 : thick}px` }).finished.catch(() => {});
  hide.cancel();
  target.animate({ opacity: [0, 1] }, { duration: 90 });
  await lift(svg, 90);
}

export function wash(el: HTMLElement) {
  el.classList.add('fresh');
  setTimeout(() => el.classList.remove('fresh'), 1900);
}
