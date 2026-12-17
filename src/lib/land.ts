const REDUCED = '(prefers-reduced-motion: reduce)';
// Phone month marks: no text, so they pop instead of getting the highlighter.
const MARK = '.bar, .dot';
const FLIGHT_MS = 700;

/** Where an item shows on the calendar (outside sheets and toasts), text versions first. */
export function itemElements(id: string): HTMLElement[] {
  const all = [...document.querySelectorAll<HTMLElement>(`[data-item-id="${CSS.escape(id)}"]`)]
    .filter((el) => !el.closest('.modal, .toast') && el.getClientRects().length > 0);
  return [...all.filter((el) => !el.matches(MARK)), ...all.filter((el) => el.matches(MARK))];
}

/** Scrolls el into view at once if it's off screen or under the toast and tab bar. */
export function bringIntoView(el: HTMLElement): void {
  const r = el.getBoundingClientRect();
  if (r.top < 0 || r.bottom > window.innerHeight - 140) el.scrollIntoView({ block: 'center', behavior: 'instant' });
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
 * A just-added item flies from the toast into its place on the calendar, then gets the highlighter wash.
 * Waits for the calendar to redraw with it; does nothing if it isn't on screen (another month, another page).
 */
export async function landItem(id: string, title: string, from: () => Element | null): Promise<void> {
  const target = await waitFor(() => itemElements(id)[0], 2500);
  if (!target) return;
  const mark = target.matches(MARK);
  bringIntoView(target);
  if (matchMedia(REDUCED).matches) return void (mark || wash(target));

  const to = target.getBoundingClientRect();
  const start = from()?.getBoundingClientRect();
  const sx = start ? start.left + start.width / 2 : window.innerWidth / 2;
  const sy = start ? start.top + start.height / 2 : window.innerHeight - 80;
  const ex = to.left + to.width / 2;
  const ey = to.top + to.height / 2;
  // A curve that rises above both ends, like a slip tossed onto the page.
  const cx = (sx + ex) / 2;
  const cy = Math.min(sy, ey) - Math.min(90, 30 + Math.abs(sy - ey) * 0.2);
  const w = Math.min(240, Math.max(130, to.width));
  const h = 32;
  const ghost = document.createElement('div');
  ghost.className = 'fly-chip';
  ghost.textContent = title;
  ghost.style.setProperty('--c', getComputedStyle(target).getPropertyValue('--c'));
  document.body.append(ghost);

  const steps = 10;
  const frames: Keyframe[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const bx = (1 - t) ** 2 * sx + 2 * (1 - t) * t * cx + t ** 2 * ex;
    const y = (1 - t) ** 2 * sy + 2 * (1 - t) * t * cy + t ** 2 * ey;
    // Grows out of the check, stays chip-sized in the air, then takes the shape of its slot.
    const size = t < 0.2 ? t / 0.2 : 1;
    const land = Math.max(0, (t - 0.7) / 0.3);
    const fw = (28 + (w - 28) * size) * (1 - land) + to.width * land;
    const fh = (28 + (h - 28) * size) * (1 - land) + to.height * land;
    // The chip stays fully on screen in the air (it starts at the check, near the edge).
    const x = land >= 1 ? bx : Math.min(Math.max(bx, fw / 2 + 8), window.innerWidth - fw / 2 - 8);
    frames.push({ left: `${x - fw / 2}px`, top: `${y - fh / 2}px`, width: `${fw}px`, height: `${fh}px`, opacity: t === 0 ? 0 : 1, rotate: `${(1 - land) * size * -4}deg` });
  }
  const hide = target.animate({ opacity: [0, 0] }, { duration: FLIGHT_MS });
  await ghost.animate(frames, { duration: FLIGHT_MS, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }).finished.catch(() => {});
  ghost.remove();
  hide.cancel();
  target.animate({ transform: mark ? ['scale(1.25, 2.4)', 'none'] : ['scale(1.04)', 'none'] }, { duration: 360, easing: 'cubic-bezier(0.3, 1.5, 0.5, 1)' });
  if (!mark) wash(target);
}

function wash(el: HTMLElement) {
  el.classList.add('fresh');
  setTimeout(() => el.classList.remove('fresh'), 1900);
}
