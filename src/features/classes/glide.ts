import { flushSync } from 'react-dom';
import { spring } from '../../lib/spring';
import { reducedMotion } from '../../lib/use-media-query';

const BOTTOM_BARS = 140;
const running = new WeakMap<HTMLElement, Animation>();
const rows = () => [...document.querySelectorAll<HTMLElement>('.work-list > li, .work-group-title')];
const nameOf = (el: HTMLElement) => el.dataset.itemId ?? el.textContent ?? '';

function scrollTo({ top, bottom, height }: DOMRect, behavior: ScrollBehavior) {
  if (top >= 0 && bottom <= window.innerHeight - BOTTOM_BARS) return;
  window.scrollBy({ top: top - (window.innerHeight - height) / 2, behavior });
}

export function glide(change: () => void, movedId: string): HTMLElement | undefined {
  const before = new Map<string, number>();
  for (const el of rows()) before.set(nameOf(el), el.getBoundingClientRect().top);
  for (const el of rows()) running.get(el)?.cancel();
  flushSync(change);
  const after = rows().map((el) => ({ el, box: el.getBoundingClientRect() }));
  const moved = after.find(({ el }) => el.dataset.itemId === movedId);
  if (moved) scrollTo(moved.box, reducedMotion() ? 'instant' : 'smooth');
  if (reducedMotion()) return moved?.el;
  const { easing, ms } = spring(0.45);
  for (const { el, box } of after) {
    const from = before.get(nameOf(el));
    if (from === undefined) {
      running.set(el, el.animate({ opacity: [0, 1] }, { duration: 240, easing: 'ease-out' }));
      continue;
    }
    const by = from - box.top;
    const lift = el === moved?.el ? { zIndex: ['1', '1'], background: ['var(--sheet)', 'var(--sheet)'] } : {};
    if (Math.abs(by) > 0.5) running.set(el, el.animate({ transform: [`translateY(${by}px)`, 'none'], ...lift }, { duration: ms, easing }));
  }
  return moved?.el;
}
