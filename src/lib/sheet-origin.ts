/**
 * An item's sheet opens out of the item that was tapped (a month chip, a week block, an agenda or Due soon row), and its
 * × sends it back there, so it's clear which item the sheet is and where it lives. Three styles are on trial behind one
 * switch (DEFAULT_SHEET_ORIGIN): `grow` morphs the item's box into the sheet, `zoom` scales the sheet out of the item's
 * spot, `edge` keeps the usual rise and flies the item's color edge into the sheet's. Only taps on calendar items start
 * it; every other popup (add sheet, scratch pad, class page sheets) opens as before. Nothing moves with reduced motion,
 * and nothing waits on it: the sheet is usable from its first frame, and a closing sheet lets taps through at once.
 */

export type SheetOrigin = 'grow' | 'zoom' | 'edge';
export const SHEET_ORIGINS: readonly SheetOrigin[] = ['grow', 'zoom', 'edge'];
/** The style used unless `?sheet=` picked another on this device. */
export const DEFAULT_SHEET_ORIGIN: SheetOrigin = 'grow';
const KEY = 'penciled:sheet-origin';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
function storage(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The style in use. `?sheet=grow|zoom|edge` picks one and remembers it on this device; `?sheet=` (empty or unknown)
 * forgets it. Blocked storage just means the default.
 */
export function sheetOriginVariant(search = typeof location === 'undefined' ? '' : location.search, store: Store | null = storage()): SheetOrigin {
  const isOrigin = (v: string | null): v is SheetOrigin => !!v && (SHEET_ORIGINS as readonly string[]).includes(v);
  const asked = new URLSearchParams(search).get('sheet');
  try {
    if (asked !== null) {
      if (isOrigin(asked)) store?.setItem(KEY, asked);
      else store?.removeItem(KEY);
      return isOrigin(asked) ? asked : DEFAULT_SHEET_ORIGIN;
    }
    const kept = store?.getItem(KEY) ?? null;
    return isOrigin(kept) ? kept : DEFAULT_SHEET_ORIGIN;
  } catch {
    return isOrigin(asked) ? asked : DEFAULT_SHEET_ORIGIN;
  }
}

export interface Box { left: number; top: number; width: number; height: number }

/** The transform (origin top left) that lays a box of size `to` over `from`: the grow style's first and last frame. */
export function boxTransform(from: Box, to: Box): string {
  const sx = Math.max(0.01, from.width / to.width);
  const sy = Math.max(0.01, from.height / to.height);
  return `translate(${round(from.left - to.left)}px, ${round(from.top - to.top)}px) scale(${round(sx, 4)}, ${round(sy, 4)})`;
}

/** Zoom: the point of the sheet's own box (may lie outside it) at the item's center, so the sheet grows out of it. */
export function zoomOrigin(from: Box, to: Box): string {
  return `${round(from.left + from.width / 2 - to.left)}px ${round(from.top + from.height / 2 - to.top)}px`;
}

/** Whether enough of the item is on screen to fly back to (not scrolled away, not under the phone's tab bar: `bottom`). */
export function onScreen(box: Box, width: number, height: number, bottom = 0): boolean {
  const visible = (a: number, len: number, max: number) => Math.min(a + len, max) - Math.max(a, 0);
  return box.width > 0 && box.height > 0 && visible(box.left, box.width, width) >= Math.min(12, box.width) && visible(box.top, box.height, height - bottom) >= Math.min(8, box.height);
}

/** Of the item's elements (a recurring class shows many), the one nearest to where the tapped one was. */
export function nearest<T>(boxes: { el: T; box: Box }[], was: Box): T | undefined {
  const d = (b: Box) => Math.hypot(b.left - was.left, b.top - was.top) + Math.abs(b.width - was.width);
  return boxes.sort((a, b) => d(a.box) - d(b.box))[0]?.el;
}

const round = (n: number, digits = 2) => Number(n.toFixed(digits));

// ---- The tapped item ----

/** A tap on a calendar item opens its sheet within this long (React renders it in the same task, often far sooner). */
const TAP_MS = 700;
let lastTap: { el: HTMLElement; at: number; used?: number } | null = null;
let variant: SheetOrigin = DEFAULT_SHEET_ORIGIN;

/**
 * Records taps on calendar items (once, at startup), so the sheet that opens next knows where it came from. Also reads
 * the style now, while `?sheet=` is still in the address (the calendar rewrites it as you move around).
 */
export function watchItemTaps(doc: Document = document): void {
  variant = sheetOriginVariant();
  doc.addEventListener('click', (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-item-id]');
    lastTap = el && !el.closest('.modal, .toast, .review-item') ? { el, at: performance.now() } : null;
  }, true);
}

export interface Origin { id: string; box: Box; color: string; background: string; radius: number; variant: SheetOrigin }

/**
 * The item a sheet opening now came from, or null: no item tap just now, or reduced motion. A tap opens one sheet: it's
 * used up, except for StrictMode asking twice in the same render.
 */
export function takeOrigin(): Origin | null {
  const tap = lastTap;
  const now = performance.now();
  if (!tap || now - tap.at > TAP_MS || (tap.used && now - tap.used > 50) || !tap.el.isConnected || reducedMotion()) return null;
  tap.used ??= now;
  return describe(tap.el, variant);
}

function describe(el: HTMLElement, variant: SheetOrigin): Origin {
  const css = getComputedStyle(el);
  return {
    id: el.dataset.itemId ?? '',
    box: el.getBoundingClientRect(),
    color: css.getPropertyValue('--c').trim(),
    background: css.backgroundColor,
    radius: parseFloat(css.borderTopLeftRadius) || 0,
    variant,
  };
}

/** The item's own fill, or for an unfilled row a light wash of its color over the sheet. */
const tintOf = (o: Origin, sheet: string) => (!transparent(o.background) ? o.background : o.color ? `color-mix(in srgb, ${o.color} 16%, ${sheet})` : sheet);

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const transparent = (color: string) => !color || color === 'transparent' || /rgba?\(.*,\s*0\)$|\/\s*0\)$/.test(color);

// ---- Opening ----

const OPEN_MS = { grow: 300, zoom: 240, edge: 320 } as const;
const CLOSE_MS = { grow: 220, zoom: 180, edge: 220 } as const;
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'; // --ease
const EASE_IN = 'cubic-bezier(0.4, 0, 0.7, 0.2)';

/**
 * Plays the opening. Runs in a layout effect, before the sheet's first paint, while `.modal[data-from]` holds back the
 * stylesheet's own rise (grow and zoom replace it; edge plays it itself here, so it can measure where the edge ends up).
 * Returns a cancel for StrictMode's rehearsal unmount.
 */
export function playOpen(dialog: HTMLElement, origin: Origin): () => void {
  const to = dialog.getBoundingClientRect();
  const parts = [...dialog.children] as HTMLElement[];
  const anims: Animation[] = [];
  const css = getComputedStyle(dialog);
  if (origin.variant === 'grow') {
    // The item's box becomes the sheet: its tint gives way to the sheet's color, then the contents come in.
    const sx = origin.box.width / to.width;
    const sy = origin.box.height / to.height;
    const r = origin.radius;
    anims.push(dialog.animate([
      {
        transformOrigin: '0 0', transform: boxTransform(origin.box, to), boxShadow: 'none',
        borderRadius: `${round(r / Math.max(sx, 0.01))}px / ${round(r / Math.max(sy, 0.01))}px`,
        // A row with no fill of its own (agenda, Due soon) starts as a light wash of its color.
        backgroundColor: tintOf(origin, css.backgroundColor),
      },
      { transformOrigin: '0 0', transform: 'none', borderRadius: css.borderRadius, backgroundColor: css.backgroundColor, boxShadow: css.boxShadow },
    ], { duration: OPEN_MS.grow, easing: EASE }));
    for (const p of parts) anims.push(p.animate({ opacity: [0, 0, 1], offset: [0, 0.35, 1] }, { duration: OPEN_MS.grow, easing: 'linear' }));
  } else if (origin.variant === 'zoom') {
    anims.push(dialog.animate([
      { transformOrigin: zoomOrigin(origin.box, to), transform: 'scale(0.55)', opacity: 0 },
      { transformOrigin: zoomOrigin(origin.box, to), opacity: 1, offset: 0.6 },
      { transformOrigin: zoomOrigin(origin.box, to), transform: 'none', opacity: 1 },
    ], { duration: OPEN_MS.zoom, easing: EASE }));
  } else {
    // Measured at rest, before the rise moves it.
    const edge = dialog.querySelector<HTMLElement>('.item-head .edge');
    const at = edge?.getBoundingClientRect();
    anims.push(...rise(dialog));
    if (edge && at) anims.push(...thread(edge, edgeOf(origin.box), at, origin.color, OPEN_MS.edge, EASE, true));
  }
  return () => anims.forEach((a) => a.cancel());
}

/** The stylesheet's own entrance for this screen size (rise on a phone, pop on a laptop), as the edge style keeps it. */
function rise(dialog: HTMLElement): Animation[] {
  const wide = matchMedia('(min-width: 760px)').matches;
  return [dialog.animate(wide
    ? { transform: ['translateY(8px) scale(0.98)', 'none'], opacity: [0, 1] }
    : { transform: ['translateY(40%)', 'none'], opacity: [0.6, 1] }, { duration: wide ? 120 : 260, easing: EASE })];
}

/** Where an item's color edge runs: down its left side (a chip's 3px, a block's 4px). */
const edgeOf = (b: Box): Box => ({ left: b.left, top: b.top, width: 4, height: b.height });

/** A strip in the item's color flying between two edges; the sheet's own edge is hidden until it lands (or as it leaves). */
function thread(edge: HTMLElement, a: Box, b: Box, color: string, ms: number, easing: string, landing: boolean): Animation[] {
  const strip = document.createElement('div');
  strip.className = 'sheet-thread';
  strip.style.cssText = `left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px;background:${color || 'var(--accent)'}`;
  document.body.append(strip);
  const [from, to] = landing ? [a, b] : [b, a];
  const fly = strip.animate({ transform: [boxTransform(from, b), boxTransform(to, b)] }, { duration: ms, easing, fill: 'forwards' });
  const hide = edge.animate({ opacity: [0, 0] }, { duration: landing ? ms : ms + 400, fill: landing ? 'none' : 'forwards' });
  void fly.finished.catch(() => {}).finally(() => strip.remove());
  fly.addEventListener('cancel', () => strip.remove());
  return [fly, hide];
}

// ---- Closing ----

/**
 * Plays the × close back into the item, if it's still on screen; returns when done, or null to close at once (the item
 * is gone or scrolled off, reduced motion). The backdrop already lets taps through (`.closing`).
 */
export function playClose(dialog: HTMLElement, origin: Origin): Promise<void> | null {
  if (reducedMotion()) return null;
  // A × pressed while it's still opening: the opening stops where it is, so the sheet is measured where it stands.
  for (const a of dialog.getAnimations({ subtree: true })) a.cancel();
  for (const t of document.querySelectorAll('.sheet-thread')) t.remove();
  const el = findItem(origin);
  if (!el) return null;
  const box = el.getBoundingClientRect();
  const to = dialog.getBoundingClientRect();
  const parts = [...dialog.children] as HTMLElement[];
  const opts = (ms: number): KeyframeAnimationOptions => ({ duration: ms, easing: EASE_IN, fill: 'forwards' });
  let main: Animation;
  if (origin.variant === 'grow') {
    const back = tintOf({ ...origin, background: getComputedStyle(el).backgroundColor }, getComputedStyle(dialog).backgroundColor);
    main = dialog.animate([
      { transformOrigin: '0 0', transform: 'none' },
      { transformOrigin: '0 0', transform: boxTransform(box, to), boxShadow: 'none', backgroundColor: back, offset: 0.85 },
      { transformOrigin: '0 0', transform: boxTransform(box, to), boxShadow: 'none', backgroundColor: back, opacity: 0 },
    ], opts(CLOSE_MS.grow));
    for (const p of parts) p.animate({ opacity: [1, 0, 0], offset: [0, 0.45, 1] }, opts(CLOSE_MS.grow));
  } else if (origin.variant === 'zoom') {
    main = dialog.animate([
      { transformOrigin: zoomOrigin(box, to), transform: 'none', opacity: 1 },
      { transformOrigin: zoomOrigin(box, to), transform: 'scale(0.55)', opacity: 0 },
    ], opts(CLOSE_MS.zoom));
  } else {
    const wide = matchMedia('(min-width: 760px)').matches;
    main = dialog.animate({ transform: ['none', wide ? 'translateY(8px) scale(0.98)' : 'translateY(40%)'], opacity: [1, 0] }, opts(CLOSE_MS.edge));
    const edge = dialog.querySelector<HTMLElement>('.item-head .edge');
    if (edge) thread(edge, edgeOf(box), edge.getBoundingClientRect(), origin.color, CLOSE_MS.edge + 60, EASE, false);
  }
  // Under the sheet, the item answers the landing with a small settle.
  const settle = () => { if (origin.variant !== 'edge') el.animate({ transform: ['scale(1.06)', 'none'] }, { duration: 180, easing: EASE }); };
  return main.finished.then(settle, () => {});
}

/** The tapped item again: the same element if it's still there, else the nearest of its elements (it may have redrawn). */
function findItem(origin: Origin): HTMLElement | null {
  const els = [...document.querySelectorAll<HTMLElement>(`[data-item-id="${CSS.escape(origin.id)}"]`)]
    .filter((el) => !el.closest('.modal, .toast, .review-item'))
    .map((el) => ({ el, box: el.getBoundingClientRect() as Box }))
    .filter(({ box }) => onScreen(box, innerWidth, innerHeight, matchMedia('(min-width: 760px)').matches ? 0 : 60));
  return nearest(els, origin.box) ?? null;
}
