// The page dim behind popups. On iPhone (iOS 26) the status bar above the page is not page pixels: WebKit paints it in
// the color of the fixed element at the page's top edge (.status-tint, styles.css), reads that color only in a frame
// where a fixed element is put in or taken out, and then fades to it over 0.1s, linear.
// So the dim is its own fixed element, .dim: putting it in or taking it out is such a frame, the strip switches color in
// that same frame (styles.css: html:has(> body > .dim:not(.out))), and the dim fades in or out over the same 0.1s,
// linear. The status bar and the page dim and undim together, frame for frame.
//
// The page's fade is timed from when WebKit starts building its frame, the status bar's from when that frame reaches the
// screen, so the dim goes in or out in a frame of its own, two frames after the popup opens or closes: with nothing else
// to paint, the two start within a millisecond or so. (Two frames is ~16–33ms; the sheet is already on its way.)
//
// Several popups can hold the dim (one over another): it clears when the last lets go. A popup replaced by another, and
// React StrictMode's rehearsal unmount, leave it steady: only the state two frames later counts.

const owners = new Set<object>();
let layer: HTMLElement | null = null;
let pending = 0;

const make = (className: string) => {
  const el = document.createElement('div');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  return el;
};

function apply() {
  const wanted = owners.size > 0;
  if (wanted === !!layer) return;
  if (wanted) {
    // Dimmed again while a clear is still fading: the status bar fades from the page color again, so the dim does too.
    document.querySelectorAll('.dim.out').forEach((el) => el.remove());
    layer = make('dim');
    document.body.append(layer);
    return;
  }
  layer!.remove();
  layer = null;
  const out = make('dim out');
  out.addEventListener('animationend', () => out.remove());
  setTimeout(() => out.remove(), 500); // in case the animation never runs
  document.body.append(out);
}

function schedule() {
  if (pending) return;
  pending = requestAnimationFrame(() => {
    pending = requestAnimationFrame(() => {
      pending = 0;
      apply();
    });
  });
}

/** Dims the page (fading in), unless it is already dimmed. */
export function dim(owner: object) {
  owners.add(owner);
  schedule();
}

/** Lets go of the dim; once the last owner has let go it clears (fading out). */
export function undim(owner: object) {
  owners.delete(owner);
  schedule();
}
