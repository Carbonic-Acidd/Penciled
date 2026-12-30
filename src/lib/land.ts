import { reducedMotion } from './use-media-query';

// Phone month marks: no text, so they pop instead of getting the highlighter.
const MARK = '.bar, .dot, .diamond';
const FLIGHT_MS = 560;
// Flight plus drawing the item in: the last stretch slows down so the build-up along the item can be seen.
const DRAW_MS = 820;
const LEAP_MS = 340;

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
export async function landItem(id: string, from: () => Element | null, onLaunch: () => void): Promise<string> {
  const els = await waitFor(() => { const e = itemElements(id); return e.length ? e : undefined; }, 2500);
  onLaunch();
  if (!els) return '';
  const mark = els.find((el) => el.matches(MARK));
  const text = els.find((el) => !el.matches(MARK));
  const target = mark ?? text!;
  const color = getComputedStyle(target).getPropertyValue('--c').trim();
  const covered = !!from()?.closest('.modal');
  if (!covered) bringIntoView(target);
  const reduced = reducedMotion();
  if (!reduced) {
    drawOtherMeetings(els, target);
    await (mark ? strokeInto(target, color, from()) : drawInto(target, color, from()));
    if (mark) target.animate({ transform: ['scale(1.25, 2.4)', 'none'] }, { duration: 360, easing: 'cubic-bezier(0.3, 1.5, 0.5, 1)' });
  }
  // Phone month: the stroke became the bar in the grid; the agenda row below is what it jumps you to.
  if (text && (mark || reduced)) {
    if (text !== target && !covered) bringIntoView(text, 'smooth');
    wash(text);
  }
  return color;
}

const MOST_DRAWN = 12;

function drawOtherMeetings(els: HTMLElement[], first: HTMLElement) {
  els.filter((el) => el !== first && el.matches(MARK) === first.matches(MARK)).slice(0, MOST_DRAWN).forEach((el, i) => {
    el.animate({ clipPath: ['inset(0 100% 0 0)', 'inset(0)'] }, { duration: 240, delay: DRAW_MS * 0.8 + i * 70, easing: 'ease-out', fill: 'backwards' });
  });
}

const NS = 'http://www.w3.org/2000/svg';

type Flight = { d: string; behind?: { sheet: Element; out: string } };

/** The flight from the + to (x, y): leaves upward on a phone (it sits low), rightward from the laptop sidebar, then comes in flat from the left. */
function flight(from: Element | null, x: number, y: number): Flight {
  const f = from?.getBoundingClientRect();
  const sx = f ? f.left + f.width / 2 : window.innerWidth / 2;
  const sy = f ? f.top + f.height / 2 : window.innerHeight - 80;
  const arrive = `${Math.max(14, x - 110)} ${y} ${x} ${y}`;
  const sheet = from?.closest('.modal');
  if (sheet?.parentElement) {
    const { top, width } = sheet.getBoundingClientRect();
    const peak = Math.max(16, top - 34);
    const pull = (peak - (sy + top) / 8) / 0.75;
    const dive = sx - Math.min(170, width * 0.4);
    const out = `M${sx} ${sy} C${sx} ${pull} ${dive} ${pull} ${dive} ${top - 3}`;
    return { d: `${out} C${dive} ${(top + y) / 2} ${arrive}`, behind: { sheet: sheet.parentElement, out } };
  }
  const c1 = sy > window.innerHeight / 2 ? `${sx} ${sy - 170}` : `${sx + 140} ${sy}`;
  return { d: `M${sx} ${sy} C${c1} ${arrive}` };
}

/** The pencil line along path d, on top of the page: a graphite smudge behind, a charcoal core so yellow reads on cream, the item's color on top. */
function pencil({ d, behind }: Flight, on: string, color: string) {
  const draw = (path: string, into: Element) => {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'fly-stroke');
    svg.innerHTML = '<path class="smudge"/><path class="core"/><path class="lead"/>';
    const [smudge, core, lead] = [...svg.querySelectorAll('path')];
    for (const p of [smudge, core, lead]) p.setAttribute('d', path);
    lead.style.stroke = color || 'var(--accent)';
    into.append(svg);
    return { svg, smudge, core, lead };
  };
  const main = draw(d + on, behind?.sheet ?? document.body);
  const front = behind && draw(behind.out, document.body);
  const both = (part: 'smudge' | 'core' | 'lead') => (front ? [front[part], main[part]] : [main[part]]);
  const lift = async (ms: number) => {
    const svgs = front ? [front.svg, main.svg] : [main.svg];
    await Promise.all(svgs.map((svg) => svg.animate({ opacity: [1, 0] }, { duration: ms, fill: 'forwards' }).finished.catch(() => {})));
    svgs.forEach((svg) => svg.remove());
  };
  const total = main.lead.getTotalLength();
  const leapMs = front ? LEAP_MS : 0;
  const leapt = front ? front.lead.getTotalLength() : 0;
  const along = (len: number, ms: number, easing: string): Keyframe[] => {
    const at = (gone: number): Keyframe => ({ strokeDasharray: `${len} 9999`, strokeDashoffset: len - gone });
    const leap = leapMs ? [{ ...at(0), offset: 0, easing: 'cubic-bezier(0.3, 0, 0.7, 0.8)' }] : [];
    return [...leap, { ...at(leapt), offset: leapMs / ms, easing: leapMs ? 'cubic-bezier(0.3, 0.4, 0.25, 1)' : easing }, at(total)];
  };
  return { svg: main.svg, smudge: both('smudge'), core: both('core'), lead: both('lead'), lift, along, leapMs, total, len: 64 };
}

const animateAll = (paths: SVGPathElement[], keyframes: Keyframe[], timing: KeyframeAnimationOptions) =>
  paths.map((p) => p.animate(keyframes, timing)).at(-1)!;

/**
 * Into a chip, block or row: the stroke flies in and slides into the item's left edge, and from there the item itself
 * is what moves across: it's drawn in left to right at the line's speed, slowing as it goes, done as it reaches the
 * right edge. The line runs on along the item to keep the timing, but is hidden over it (an even-odd clip with a hole
 * where the item is), so only the item shows.
 */
async function drawInto(target: HTMLElement, color: string, from: Element | null) {
  const to = target.getBoundingClientRect();
  const y = to.top + to.height / 2;
  const { svg, smudge, core, lead, lift, along, leapMs, total, len } = pencil(flight(from, to.left, y), ` L${to.right} ${y}`, color);
  const before = total - to.width; // path length up to the item's left edge
  svg.style.clipPath = `path(evenodd, "M0 0H${innerWidth}V${innerHeight}H0Z M${to.left} ${to.top - 6}H${to.right + 8}V${to.bottom + 6}H${to.left}Z")`;
  const ms = leapMs + DRAW_MS;
  const run = (p: SVGPathElement[], l: number) => animateAll(p, along(l, ms, 'cubic-bezier(0.35, 0, 0.25, 1)'), { duration: ms, fill: 'forwards' });
  run(smudge, len * 1.7);
  run(core, len);
  const head = run(lead, len);
  target.style.clipPath = 'inset(0 100% 0 0)';
  const follow = () => {
    const s = len - parseFloat(getComputedStyle(lead.at(-1)!).strokeDashoffset);
    target.style.clipPath = `inset(0 ${100 - Math.min(1, Math.max(0, (s - before) / to.width)) * 100}% 0 0)`;
    if (head.playState === 'running') requestAnimationFrame(follow);
  };
  requestAnimationFrame(follow);
  await head.finished.catch(() => {});
  target.style.removeProperty('clip-path');
  await lift(160);
}

/** Into a phone month mark: the stroke runs along the bar (a dot or diamond is a zero-length stroke) and thickens into it. */
async function strokeInto(target: HTMLElement, color: string, from: Element | null) {
  const to = target.getBoundingClientRect();
  // The stroke runs between its round caps' centers.
  const round = target.matches('.dot, .diamond');
  const thick = Math.min(to.height, 14);
  const y = to.top + to.height / 2;
  const x1 = round ? to.left + to.width / 2 : to.right - thick / 2;
  const x0 = round ? x1 - 24 : to.left + thick / 2;
  const run = round ? 0.01 : Math.max(0.01, x1 - x0);
  const { smudge, core, lead, lift, along, leapMs, total, len } = pencil(flight(from, x0, y), ` L${x1} ${y}`, color);
  // The head reaches the bar's end at 78%; then the tail catches up to the bar's length as the stroke thickens.
  const ms = leapMs + FLIGHT_MS;
  const dash = (p: SVGPathElement[], l: number, end: Keyframe, last: Keyframe) => animateAll(p, [
    ...along(l, ms, 'cubic-bezier(0.45, 0, 0.2, 1)').slice(0, -1),
    { strokeDasharray: `${l} 9999`, strokeDashoffset: l - total, offset: (leapMs + FLIGHT_MS * 0.78) / ms, easing: 'ease-out', ...end },
    { strokeDasharray: `${run} 9999`, strokeDashoffset: run - total, ...last },
  ], { duration: ms, fill: 'forwards' });
  const hide = target.animate({ opacity: [0, 0] }, { duration: ms });
  dash(smudge, len * 1.7, { opacity: 0.4 }, { opacity: 0 });
  dash(core, len, { opacity: 1 }, { opacity: 0 });
  await dash(lead, len, { strokeWidth: '3px' }, { strokeWidth: `${round ? 7 : thick}px` }).finished.catch(() => {});
  hide.cancel();
  target.animate({ opacity: [0, 1] }, { duration: 90 });
  await lift(90);
}

export function wash(el: HTMLElement) {
  el.classList.add('fresh');
  setTimeout(() => el.classList.remove('fresh'), 1900);
}
