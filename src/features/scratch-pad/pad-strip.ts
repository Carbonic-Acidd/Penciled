import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { showCaret } from '../../components/sketch-keyboard/show-caret';
import { spring } from '../../lib/spring';
import { reducedMotion } from '../../lib/use-media-query';
import type { ScratchTab } from './scratch-tabs';
import { dragVelocity, pastSlop, readIntent, resist, turnOnRelease, unresist, type Sample } from './swipe-math';

const GAP = 12;
const SETTLE_S = 0.35;

type Strip = {
  current: () => ScratchTab;
  noteAt: (step: number) => ScratchTab | undefined;
  stepTo: (tab: ScratchTab) => number;
  swipeTo: (tab: ScratchTab) => void;
};

type Peek = { el: HTMLElement; slot: number; id: string };

type Touching = {
  id: number;
  x: number;
  y: number;
  at: number;
  base: number;
  caret: string;
  sideways: boolean;
  samples: Sample[];
};

const across = (x: number) => `translate3d(${x}px, 0, 0)`;

const caretOf = (field: HTMLTextAreaElement) => `${field.selectionStart}-${field.selectionEnd}`;

function showTab(copy: HTMLElement, tab: ScratchTab) {
  if (tab.color) copy.dataset.color = tab.color;
  else delete copy.dataset.color;
  copy.style.setProperty('--c', tab.color ?? 'transparent');
  const name = copy.querySelector('input');
  if (name) name.value = tab.name;
  const check = copy.querySelector('.pad-color svg');
  for (const swatch of copy.querySelectorAll<HTMLElement>('.pad-color')) {
    const own = swatch.style.getPropertyValue('--c') === (tab.color ?? '');
    swatch.setAttribute('aria-pressed', String(own));
    if (own && check) swatch.firstElementChild?.append(check);
  }
}

function hideFromEveryone(copy: HTMLElement) {
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  for (const el of [copy, ...copy.querySelectorAll('*')]) {
    for (const name of ['role', 'aria-label', 'title', 'inputmode', 'data-keys-mode']) el.removeAttribute(name);
  }
}

function copyPage(page: HTMLElement, { tab, scroll }: { tab: ScratchTab; scroll: number | 'end' }) {
  const real = page.querySelector('textarea')!;
  const copy = page.cloneNode(true) as HTMLElement;
  copy.classList.add('pad-peek');
  copy.classList.toggle('typing', document.activeElement === real);
  showTab(copy, tab);
  hideFromEveryone(copy);
  Object.assign(copy.style, { top: `${page.offsetTop}px`, left: `${page.offsetLeft}px`, width: `${page.offsetWidth}px`, height: `${page.offsetHeight}px` });
  const field = copy.querySelector('textarea')!;
  field.readOnly = true;
  field.tabIndex = -1;
  field.style.height = `${real.offsetHeight}px`;
  page.before(copy);
  field.value = tab.body;
  if (scroll === 'end') showCaret(field);
  else field.scrollTop = scroll;
  return copy;
}

function followFinger(field: HTMLTextAreaElement, strip: Strip) {
  const page = field.closest<HTMLElement>('.pad-page')!;
  const view = page.parentElement!;
  let offset = 0;
  let peeks: Peek[] = [];
  let settling: Animation[] = [];
  let touching: Touching | null = null;
  let switching = false;

  const apart = () => page.offsetWidth + GAP;
  const typing = () => !field.readOnly && !!document.activeElement?.matches('input, textarea');
  const where = () => (settling.length ? new DOMMatrix(getComputedStyle(page).transform).m41 : offset);
  const endOfRow = (at: number) => !!at && !strip.noteAt(at > 0 ? -1 : 1);

  function drop(gone: (peek: Peek) => boolean) {
    peeks.filter(gone).forEach((p) => p.el.remove());
    peeks = peeks.filter((p) => !gone(p));
  }

  function stop() {
    settling.forEach((a) => a.cancel());
    settling = [];
  }

  function rest() {
    stop();
    drop(() => true);
    offset = 0;
    page.style.transform = '';
  }

  function cancel() {
    if (switching) return;
    touching = null;
    rest();
  }

  function cover(slot: number) {
    const tab = strip.noteAt(slot);
    if (!slot || peeks.find((p) => p.slot === slot)?.id === tab?.id) return;
    drop((p) => p.slot === slot);
    if (tab) peeks.push({ el: copyPage(page, { tab, scroll: typing() ? 'end' : 0 }), slot, id: tab.id });
  }

  function place(at: number) {
    offset = at;
    page.style.transform = at ? across(at) : '';
    peeks.forEach((p) => (p.el.style.transform = across(at + p.slot * apart())));
  }

  function drag(to: number) {
    if (to) {
      cover(Math.floor(-to / apart()));
      cover(Math.ceil(-to / apart()));
    }
    place(to);
  }

  function settle(from: number) {
    stop();
    if (!from || reducedMotion()) return rest();
    const { easing, ms } = spring(SETTLE_S);
    const slideIn = (el: HTMLElement, end: number) => el.animate([{ transform: across(end + from) }, { transform: across(end) }], { duration: ms, easing });
    place(0);
    settling = [slideIn(page, 0), ...peeks.map((p) => slideIn(p.el, p.slot * apart()))];
    const running = settling;
    void Promise.all(running.map((a) => a.finished)).then(() => settling === running && rest(), () => {});
  }

  function slide(to: ScratchTab, change: () => void) {
    touching = null;
    const by = Math.sign(strip.stepTo(to));
    if (!by) return change();
    const from = where();
    stop();
    const moving = !reducedMotion();
    if (!moving) rest();
    const leaving = strip.current();
    const old = moving ? copyPage(page, { tab: leaving, scroll: field.scrollTop }) : null;
    switching = true;
    change();
    switching = false;
    if (!old) return;
    page.querySelector('.pad-edit')?.getAnimations().forEach((a) => a.finish());
    drop((p) => p.slot === by);
    peeks = [...peeks.map((p) => ({ ...p, slot: p.slot - by })), { el: old, slot: -by, id: leaving.id }];
    settle(from + by * apart());
  }

  function release(cancelled: boolean, at: number) {
    const t = touching;
    touching = null;
    if (!t) return;
    const by = cancelled || !t.sideways || caretOf(field) !== t.caret
      ? 0
      : turnOnRelease({ dx: t.samples[t.samples.length - 1].x - t.x, velocity: dragVelocity(t.samples, at), width: page.offsetWidth });
    const tab = by ? strip.noteAt(by) : undefined;
    if (tab) return slide(tab, () => strip.swipeTo(tab));
    settle(offset);
  }

  function onStart(e: TouchEvent) {
    if (e.touches.length > 1) return release(true, e.timeStamp);
    const moving = settling.length > 0;
    const target = e.target as Element;
    if (target !== field && !(moving && !target.closest('button, input'))) return;
    const shown = where();
    if (moving) {
      stop();
      place(shown);
    }
    const { identifier: id, clientX: x, clientY: y } = e.touches[0];
    const base = endOfRow(shown) ? unresist(shown, page.offsetWidth) : shown;
    touching = { id, x, y, at: e.timeStamp, base, caret: caretOf(field), sideways: false, samples: [{ x, at: e.timeStamp }] };
  }

  function onMove(e: TouchEvent) {
    const t = touching;
    const finger = t && [...e.touches].find((f) => f.identifier === t.id);
    if (!t || !finger) return;
    if (e.touches.length > 1) return release(true, e.timeStamp);
    const dx = finger.clientX - t.x;
    if (!t.sideways) {
      const intent = caretOf(field) === t.caret ? readIntent({ dx, dy: finger.clientY - t.y, ms: e.timeStamp - t.at }) : 'other';
      if (intent === 'other') return release(true, e.timeStamp);
      t.sideways = intent === 'sideways';
    }
    t.samples.push({ x: finger.clientX, at: e.timeStamp });
    if (!t.sideways) return;
    if (e.cancelable) e.preventDefault();
    if (reducedMotion()) return;
    const to = t.base + pastSlop(dx);
    drag(endOfRow(to) ? resist(to, page.offsetWidth) : to);
  }

  function onEnd(e: TouchEvent) {
    if (!touching || ![...e.changedTouches].some((f) => f.identifier === touching?.id)) return;
    if (touching.sideways && e.cancelable) e.preventDefault();
    release(e.type === 'touchcancel', e.timeStamp);
  }

  view.addEventListener('touchstart', onStart, { passive: true });
  view.addEventListener('touchmove', onMove, { passive: false });
  view.addEventListener('touchend', onEnd);
  view.addEventListener('touchcancel', onEnd);
  return {
    slide,
    cancel,
    destroy() {
      rest();
      view.removeEventListener('touchstart', onStart);
      view.removeEventListener('touchmove', onMove);
      view.removeEventListener('touchend', onEnd);
      view.removeEventListener('touchcancel', onEnd);
    },
  };
}

type PadStrip = {
  shown: boolean;
  offline: boolean;
  tabs: ScratchTab[];
  selected: ScratchTab | undefined;
  swipeTo: (tab: ScratchTab) => void;
};

export function usePadStrip(field: RefObject<HTMLTextAreaElement | null>, { shown, offline, tabs, selected, swipeTo }: PadStrip) {
  const latest = useRef({ tabs, selected, swipeTo });
  const follow = useRef<ReturnType<typeof followFinger>>(undefined);

  useLayoutEffect(() => {
    latest.current = { tabs, selected, swipeTo };
  });

  const underway = `${selected?.id} ${tabs.map((t) => t.id).join()} ${offline}`;
  useLayoutEffect(() => follow.current?.cancel(), [underway]);

  useEffect(() => {
    if (!shown) return;
    const at = () => latest.current.tabs.indexOf(latest.current.selected!);
    const made = followFinger(field.current!, {
      current: () => latest.current.selected!,
      noteAt: (step) => latest.current.tabs[at() + step],
      stepTo: (tab) => latest.current.tabs.findIndex((t) => t.id === tab.id) - at(),
      swipeTo: (tab) => latest.current.swipeTo(tab),
    });
    follow.current = made;
    return () => {
      follow.current = undefined;
      made.destroy();
    };
  }, [shown, field]);

  return (to: ScratchTab, change: () => void) => (follow.current ? follow.current.slide(to, change) : change());
}
