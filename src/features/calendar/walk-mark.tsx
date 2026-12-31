import { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

const AROUND = 5;

export function loop(w: number, h: number): string {
  const r = Math.min(9, h / 2 - 2);
  return [
    `M${r + 6} 3.4`,
    `Q${w * 0.55} 0.6 ${w - r - 2} 2.2 Q${w - 1} 2.6 ${w - 1.6} ${r + 3}`,
    `Q${w - 0.4} ${h * 0.55} ${w - 2} ${h - r - 1} Q${w - 2.6} ${h - 1.4} ${w - r - 4} ${h - 2}`,
    `Q${w * 0.45} ${h - 0.4} ${r + 2} ${h - 1.8} Q1.4 ${h - 2.2} 1.8 ${h - r - 2}`,
    `Q0.6 ${h * 0.5} 2.4 ${r} Q3.6 1.6 ${r + 14} 1.2`,
  ].join(' ');
}

function around(el: HTMLElement) {
  const parent = el.offsetParent ?? el;
  const grid = el.closest('.month, .hg-body, .hg-head') ?? el;
  const room = (space: number) => Math.min(AROUND, Math.max(0, Math.floor(space)));
  const top = room(el.offsetTop);
  const right = room(grid.getBoundingClientRect().right - el.getBoundingClientRect().right);
  const bottom = room(parent.clientHeight - el.offsetTop - el.offsetHeight);
  return { x: el.offsetLeft - AROUND, y: el.offsetTop - top, w: AROUND + el.offsetWidth + right, h: top + el.offsetHeight + bottom };
}

export function WalkMark({ el, held }: { el: HTMLElement; held: boolean }) {
  const [box, setBox] = useState(() => around(el));
  useLayoutEffect(() => {
    const measure = () => setBox((was) => {
      const now = around(el);
      return was.x === now.x && was.y === now.y && was.w === now.w && was.h === now.h ? was : now;
    });
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    if (el.offsetParent) resized.observe(el.offsetParent);
    return () => resized.disconnect();
  });
  useLayoutEffect(() => {
    if (el.dataset.itemKey) el.setAttribute('aria-keyshortcuts', 'X');
    return () => el.removeAttribute('aria-keyshortcuts');
  }, [el]);
  return el.offsetParent && createPortal(
    <svg className={`walk-mark${held ? ' held' : ''}`} width={box.w} height={box.h} style={{ left: box.x, top: box.y }} aria-hidden="true">
      <path d={loop(box.w, box.h)} pathLength={1} />
    </svg>,
    el.offsetParent,
  );
}
