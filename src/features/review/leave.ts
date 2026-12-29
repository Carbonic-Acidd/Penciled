import { setItemHidden } from '../../lib/data-events';
import { settle } from '../../lib/settle';
import { reducedMotion } from '../../lib/use-media-query';

const WASH_MS = 200;
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The Calendar link on screen now: the tab bar's on a phone, the sidebar's on a laptop. */
const calendarLink = () => [...document.querySelectorAll<HTMLElement>('a.tab[href="/"], a.side-link[href="/"]')].find((el) => el.getClientRects().length > 0);

/**
 * Approving: the card washes over in its class color, then turns into a calendar chip that arcs into the Calendar
 * tab, which hops as it lands. Resolves as soon as the chip has taken the card's place (the flight carries on by
 * itself), so the card can leave the page while it flies.
 */
export async function flyToCalendar(card: HTMLElement | null): Promise<void> {
  const target = calendarLink();
  const icon = target?.querySelector<SVGElement>('.icon');
  if (!card || !icon || reducedMotion()) return;
  card.classList.add('approving');
  await wait(WASH_MS);
  const r = card.getBoundingClientRect();
  const chip = document.createElement('div');
  chip.className = 'review-flier';
  chip.setAttribute('aria-hidden', 'true');
  chip.textContent = card.querySelector('.review-title .words')?.firstChild?.textContent ?? '';
  chip.style.cssText = `--c:${getComputedStyle(card).getPropertyValue('--c')};left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
  document.body.append(chip);
  card.style.opacity = '0';

  // The flight carries on by itself; a cancelled animation just ends it.
  void fly(chip, r, icon).catch(() => {}).finally(() => chip.remove());
}

/** The chip's flight from the card `r` to the Calendar `icon`. */
async function fly(chip: HTMLElement, r: DOMRect, icon: SVGElement): Promise<void> {
  const t = icon.getBoundingClientRect();
  // Folds into a chip where the title was...
  const w = Math.min(170, r.width);
  const h = 28;
  const fold = { left: `${r.left + 4}px`, top: `${r.top + 10}px`, width: `${w}px`, height: `${h}px`, borderRadius: '6px', fontSize: '0.8125rem' };
  await chip.animate([{}, fold], { duration: 240, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'forwards' }).finished;
  // ...then arcs (a little up and over first) into the Calendar icon, shrinking as it goes.
  const x0 = r.left + 4 + w / 2;
  const y0 = r.top + 10 + h / 2;
  const x1 = t.left + t.width / 2;
  const y1 = t.top + t.height / 2;
  const kx = x0 + (x1 - x0) * 0.15 + 60;
  const ky = Math.min(y0, y1) - 50;
  const frames: Keyframe[] = [];
  for (let i = 0; i <= 20; i++) {
    const u = i / 20;
    const e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
    const x = (1 - e) ** 2 * x0 + 2 * (1 - e) * e * kx + e * e * x1;
    const y = (1 - e) ** 2 * y0 + 2 * (1 - e) * e * ky + e * e * y1;
    frames.push({ transform: `translate(${x - x0}px, ${y - y0}px) scale(${1 - 0.82 * e})`, opacity: e > 0.85 ? (1 - e) / 0.15 : 1 });
  }
  await chip.animate(frames, { duration: 560, fill: 'forwards' }).finished;
  icon.animate([{ transform: 'none' }, { transform: 'translateY(-4px) scale(1.12)', offset: 0.4 }, { transform: 'none' }], { duration: 360, easing: 'ease-out' });
}

/** Swiping: the card carries on off the side it was pulled toward. */
export async function slideOut(card: HTMLElement | null, dir: 1 | -1): Promise<void> {
  if (!card || reducedMotion()) return;
  const from = new DOMMatrix(getComputedStyle(card).transform).m41;
  await card.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${dir * (card.offsetWidth + 40)}px)` }], {
    duration: 180, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards',
  }).finished.catch(() => {});
  card.style.opacity = '0';
}

/**
 * After `motion`, takes the items off the page at once and the cards below close up in one spring (settle.ts), like
 * eraseItem does. Returns what brings them back (all of them, or the ones the server refused).
 */
export async function leave(ids: string[], motion: Promise<unknown>): Promise<(only?: string[]) => void> {
  await motion;
  settle(() => ids.forEach((id) => setItemHidden(id, true)));
  return (only = ids) => settle(() => only.forEach((id) => setItemHidden(id, false)));
}
