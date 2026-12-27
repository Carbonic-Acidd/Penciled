import { flushSync } from 'react-dom';
import { spring } from '../../lib/spring';
import { reducedMotion } from '../../lib/use-media-query';

const RESIZE_S = 0.4;
const THUMB_S = 0.35;
const OUT_MS = 140;
const IN: KeyframeAnimationOptions = { duration: 200, delay: 60, easing: 'ease-out', fill: 'backwards' };

let resizing: Animation | null = null;
let settle = () => {};

const contents = (sheet: HTMLElement) => [...sheet.children].filter((el): el is HTMLElement =>
  el instanceof HTMLElement && el.offsetHeight > 0 && !el.matches('.modal-grip, .modal-head'));

function boxIn(sheet: HTMLElement, el: Element) {
  const outer = sheet.getBoundingClientRect();
  const { left, top, width, height } = el.getBoundingClientRect();
  return { left: left - outer.left, top: top - outer.top + sheet.scrollTop, width, height };
}

function fadeOut(sheet: HTMLElement, el: HTMLElement, { left, top, width, height }: ReturnType<typeof boxIn>, display: string) {
  const { cssText } = el.style;
  const isGone = !el.isConnected;
  Object.assign(el.style, { display, position: 'absolute', margin: '0', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  el.inert = true;
  if (isGone) sheet.append(el);
  const fading = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: OUT_MS, easing: 'ease-out', fill: 'forwards' });
  return () => {
    fading.cancel();
    el.inert = false;
    el.style.cssText = cssText;
    if (isGone) el.remove();
  };
}

export function morphSheet(update: () => void) {
  const sheet = document.querySelector<HTMLElement>('.modal.add-sheet');
  if (!sheet || reducedMotion()) return update();
  const from = sheet.offsetHeight;
  settle();
  const before = contents(sheet).map((el) => ({ el, box: boxIn(sheet, el), display: getComputedStyle(el).display }));
  const button = sheet.querySelector('.add-photo .icon');
  const pressed = button && boxIn(sheet, button);
  const said = sheet.querySelector<HTMLElement>('.photo-said');
  const line = sheet.querySelector<SVGPathElement>('.photo-scribble path');
  const list = sheet.querySelector('.photo-list');
  const shown = said ? getComputedStyle(said).opacity : '';
  const inked = line && getComputedStyle(line);
  const drawn = { strokeDasharray: inked?.strokeDasharray ?? '', strokeDashoffset: inked?.strokeDashoffset ?? '' };
  const scrolled = list?.scrollTop ?? 0;
  flushSync(update);
  const to = sheet.offsetHeight;
  const after = contents(sheet);
  const thumb = sheet.querySelector<HTMLElement>('.photo-thumb');
  if (thumb && pressed?.width) {
    const box = boxIn(sheet, thumb);
    const x = pressed.left + pressed.width / 2 - box.left - box.width / 2;
    const y = pressed.top + pressed.height / 2 - box.top - box.height / 2;
    const { easing, ms } = spring(THUMB_S);
    thumb.animate([{ transform: `translate(${x}px, ${y}px) scale(0.6)` }, { transform: 'none' }], { duration: ms, easing });
  }
  if (said && line && !line.isConnected) {
    said.style.opacity = shown;
    Object.assign(line.style, drawn);
  } else line?.animate([drawn, { strokeDasharray: '100 200', strokeDashoffset: '0' }], { duration: 400, easing: 'ease-out' });
  for (const el of after) if (!before.some((b) => b.el === el)) el.animate([{ opacity: 0 }, { opacity: 1 }], IN);
  sheet.dataset.morphing = '';
  const restore = before.filter(({ el }) => !after.includes(el)).map(({ el, box, display }) => fadeOut(sheet, el, box, display));
  if (list) list.scrollTop = scrolled;
  const { easing, ms } = spring(RESIZE_S);
  const resize = sheet.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: ms, easing });
  resizing = resize;
  settle = () => {
    settle = () => {};
    resizing = null;
    resize.cancel();
    restore.forEach((undo) => undo());
    delete sheet.dataset.morphing;
  };
  resize.onfinish = () => settle();
}

export const holdSheet = () => resizing?.pause();
export const releaseSheet = () => resizing?.play();
