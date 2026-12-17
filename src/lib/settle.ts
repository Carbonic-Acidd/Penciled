const MS = 340;
const EASE = 'cubic-bezier(0.32, 0, 0.15, 1)';
const WINDOW_MS = 4000;

type Rect = { left: number; top: number; width: number; height: number };
const offsets = (el: HTMLElement): Rect => ({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight });

/**
 * After something is erased: for the next few seconds, when the page redraws without it, the lists around it
 * (marked data-settle: the agenda, Due soon) grow or shrink to their new height smoothly instead of snapping, and
 * what newly appears in them ("Nothing due…") fades in; hour-grid blocks that get wider or move slide there.
 * Call it once the item's own gap has closed, before the delete; returns stop(), which ends it early.
 */
export function settleNextRedraw(): () => void {
  const boxes = [...document.querySelectorAll<HTMLElement>('[data-settle]')].filter((b) => b.getClientRects().length > 0);
  const cols = [...document.querySelectorAll<HTMLElement>('.hg-cols')];
  if (!boxes.length && !cols.length) return () => {};
  const heights = new Map(boxes.map((b) => [b, b.getBoundingClientRect().height]));
  const blocks = new Map([...document.querySelectorAll<HTMLElement>('.hg-block[data-item-id]')].map((b) => [b, offsets(b)]));
  const running = new Map<HTMLElement, Animation>();

  const observer = new MutationObserver((records) => {
    // Runs after React's DOM changes and before the browser paints them.
    for (const box of boxes) {
      if (!box.isConnected) continue;
      const anim = running.get(box);
      // Mid-animation, where it is now is the animated height; otherwise the height before this redraw.
      const from = anim?.playState === 'running' ? box.getBoundingClientRect().height : heights.get(box)!;
      anim?.cancel();
      const to = box.getBoundingClientRect().height;
      heights.set(box, to);
      if (Math.abs(from - to) < 1) continue;
      running.set(box, box.animate({ height: [`${from}px`, `${to}px`], overflow: ['hidden', 'hidden'] }, { duration: MS, easing: EASE }));
    }
    for (const r of records) {
      if (!boxes.some((b) => b.contains(r.target))) continue;
      for (const n of r.addedNodes) {
        if (n instanceof HTMLElement) n.animate({ opacity: [0, 1] }, { duration: 260, delay: 80, easing: 'ease-out', fill: 'backwards' });
      }
      // An agenda day that just went quiet says "Nothing planned" (a ::after): that fades in too.
      if (r.type === 'attributes' && r.target instanceof HTMLElement && r.target.matches('.agenda-day.quiet') && !r.oldValue?.includes('quiet')) {
        r.target.querySelector('.when')?.animate({ opacity: [0, 1] }, { duration: 260, delay: 80, easing: 'ease-out', fill: 'backwards', pseudoElement: '::after' });
      }
    }
    for (const [block, before] of blocks) {
      if (!block.isConnected) {
        blocks.delete(block);
        continue;
      }
      const anim = running.get(block);
      const was = anim?.playState === 'running' ? offsets(block) : before;
      anim?.cancel();
      const now = offsets(block);
      blocks.set(block, now);
      if (was.left === now.left && was.top === now.top && was.width === now.width && was.height === now.height) continue;
      running.set(block, block.animate(
        { left: [`${was.left}px`, `${now.left}px`], top: [`${was.top}px`, `${now.top}px`], width: [`${was.width}px`, `${now.width}px`], height: [`${was.height}px`, `${now.height}px`] },
        { duration: MS, easing: EASE },
      ));
    }
  });
  const watch: MutationObserverInit = { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'], attributeOldValue: true };
  for (const root of [...boxes, ...cols]) observer.observe(root, watch);
  const stop = () => {
    clearTimeout(timer);
    observer.disconnect();
  };
  const timer = setTimeout(stop, WINDOW_MS);
  return stop;
}
