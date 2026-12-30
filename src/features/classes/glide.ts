import { flushSync } from 'react-dom';
import { spring } from '../../lib/spring';
import { reducedMotion } from '../../lib/use-media-query';

const rows = () => [...document.querySelectorAll<HTMLElement>('.work-list > li, .work-group-title')];
const nameOf = (el: HTMLElement) => el.dataset.itemId ?? el.textContent ?? '';

export function glide(change: () => void, movedId: string): HTMLElement | undefined {
  const before = new Map(rows().map((el) => [nameOf(el), el.getBoundingClientRect().top]));
  flushSync(change);
  const after = rows();
  if (!reducedMotion()) {
    const { easing, ms } = spring(0.45);
    for (const el of after) {
      const from = before.get(nameOf(el));
      if (from === undefined) {
        el.animate({ opacity: [0, 1] }, { duration: 240, easing: 'ease-out' });
        continue;
      }
      const by = from - el.getBoundingClientRect().top;
      const lift = el.dataset.itemId === movedId ? { zIndex: ['1', '1'], background: ['var(--sheet)', 'var(--sheet)'] } : {};
      if (Math.abs(by) > 0.5) el.animate({ transform: [`translateY(${by}px)`, 'none'], ...lift }, { duration: ms, easing });
    }
  }
  return after.find((el) => el.dataset.itemId === movedId);
}
