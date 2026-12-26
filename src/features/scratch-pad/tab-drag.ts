import { reducedMotion } from '../../lib/use-media-query';

const HOLD_MS = 300;
const SLOP = 8;
const EDGE = 40;
const SCROLL_PX_PER_MS = 0.4;
const LIFT = -4;
const SETTLE = { duration: 200, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };

type Parts = { strip: HTMLElement; list: HTMLElement; pencil: HTMLElement };
type Lifted = {
  tabs: HTMLElement[];
  boxes: { left: number; right: number }[];
  from: number;
  to: number;
  selected: number;
  scroll: number;
  at: number;
  frame: number;
};
type Drag = { pointer: number; tab: HTMLElement; startX: number; x: number; hold?: ReturnType<typeof setTimeout>; lifted?: Lifted };

const isSelected = (tab: HTMLElement) => tab.getAttribute('aria-selected') === 'true';

export function dragTabs({ strip, list, pencil }: Parts, canMove: () => boolean, onMove: (id: string, to: number) => void): () => void {
  let drag: Drag | null = null;
  let justDropped = false;
  const allTabs = () => [...list.querySelectorAll<HTMLElement>('[data-tab]')];

  function settled(part: HTMLElement) {
    part.getAnimations().forEach((a) => a.cancel());
    part.removeAttribute('data-held');
  }

  function lift(d: Drag) {
    const tabs = allTabs();
    const from = tabs.indexOf(d.tab);
    if (from < 0 || tabs.length < 2) return letGo(false);
    for (const p of [...tabs, pencil]) settled(p);
    strip.setPointerCapture(d.pointer);
    list.toggleAttribute('data-dragging', true);
    d.tab.toggleAttribute('data-held', true);
    d.lifted = {
      tabs,
      boxes: tabs.map((t) => ({ left: t.offsetLeft, right: t.offsetLeft + t.offsetWidth })),
      from,
      to: from,
      selected: tabs.findIndex(isSelected),
      scroll: strip.scrollLeft,
      at: performance.now(),
      frame: 0,
    };
    pencil.toggleAttribute('data-held', d.lifted.selected === from);
    follow(d, d.lifted);
  }

  function follow(d: Drag, l: Lifted) {
    const now = performance.now();
    const edges = strip.getBoundingClientRect();
    const pull = d.x < edges.left + EDGE ? -1 : d.x > edges.right - EDGE ? 1 : 0;
    if (pull) strip.scrollLeft += pull * SCROLL_PX_PER_MS * (now - l.at);
    l.at = now;

    const held = l.boxes[l.from];
    const wanted = d.x - d.startX + strip.scrollLeft - l.scroll;
    const moved = Math.max(l.boxes[0].left - held.left, Math.min(l.boxes[l.boxes.length - 1].right - held.right, wanted));
    const ways = l.boxes.map(({ left, right }, i) => {
      const middle = (left + right) / 2;
      if (i < l.from && held.left + moved < middle) return 1;
      return i > l.from && held.right + moved > middle ? -1 : 0;
    });
    const room = held.right - held.left + l.boxes[1].left - l.boxes[0].right;
    const shifts = ways.map((way, i) => (i === l.from ? moved : way * room));
    l.to = l.from - ways.reduce<number>((sum, way) => sum + way, 0);
    l.tabs.forEach((t, i) => (t.style.translate = `${shifts[i]}px ${i === l.from && i !== l.selected ? LIFT : 0}px`));
    pencil.style.translate = `${shifts[l.selected]}px 0px`;
    l.frame = requestAnimationFrame(() => follow(d, l));
  }

  function letGo(keep: boolean) {
    const d = drag;
    drag = null;
    clearTimeout(d?.hold);
    const l = d?.lifted;
    if (!d || !l) return;
    cancelAnimationFrame(l.frame);
    const parts = [...l.tabs, pencil];
    const lefts = parts.map((p) => p.getBoundingClientRect().left);
    list.removeAttribute('data-dragging');
    for (const p of parts) p.style.translate = '';
    const id = d.tab.dataset.tab;
    const now = allTabs();
    const sameTabs = now.length === l.tabs.length && now.every((t, i) => t === l.tabs[i]);
    if (keep && id && sameTabs && l.to !== l.from) onMove(id, l.to);
    justDropped = true;
    setTimeout(() => (justDropped = false));
    for (const p of parts) p.getAnimations().forEach((a) => a.cancel());
    if (reducedMotion()) return parts.forEach(settled);
    parts.forEach((p, i) => {
      const by = lefts[i] - p.getBoundingClientRect().left;
      const lifted = p === d.tab && l.from !== l.selected;
      if (!by && !lifted) return settled(p);
      const landed = { translate: '0px 0px', ...(lifted && { borderBottomLeftRadius: '0px', borderBottomRightRadius: '0px' }) };
      p.animate([{ translate: `${by}px ${lifted ? LIFT : 0}px` }, landed], SETTLE).onfinish = () => settled(p);
    });
  }

  function onDown(e: PointerEvent) {
    if (drag?.lifted) return;
    letGo(false);
    const tabs = allTabs();
    if (!canMove() || tabs.length < 2 || e.button !== 0 || e.ctrlKey) return;
    const on = e.target as Element;
    const tab = pencil.contains(on) ? tabs.find(isSelected) : tabs.find((t) => t.contains(on));
    if (!tab) return;
    const d: Drag = { pointer: e.pointerId, tab, startX: e.clientX, x: e.clientX };
    if (e.pointerType !== 'mouse') d.hold = setTimeout(() => lift(d), HOLD_MS);
    drag = d;
  }

  function onPointerMove(e: PointerEvent) {
    if (drag?.pointer !== e.pointerId) return;
    drag.x = e.clientX;
    if (drag.lifted || Math.abs(drag.x - drag.startX) <= SLOP) return;
    if (drag.hold || !e.buttons) letGo(false);
    else lift(drag);
  }

  const onEnd = (e: PointerEvent) => drag?.pointer === e.pointerId && letGo(e.type === 'pointerup');
  const keepStill = (e: Event) => drag?.lifted && e.preventDefault();
  const skipClick = (e: MouseEvent) => {
    if (!justDropped) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const listening = new AbortController();
  const { signal } = listening;
  strip.addEventListener('pointerdown', onDown, { signal });
  strip.addEventListener('pointermove', onPointerMove, { signal });
  strip.addEventListener('pointerup', onEnd, { signal });
  strip.addEventListener('pointercancel', onEnd, { signal });
  strip.addEventListener('touchmove', keepStill, { signal, passive: false });
  strip.addEventListener('contextmenu', keepStill, { signal });
  strip.addEventListener('click', skipClick, { signal, capture: true });
  return () => {
    listening.abort();
    letGo(false);
  };
}
