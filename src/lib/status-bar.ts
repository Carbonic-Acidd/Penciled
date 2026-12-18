// Keeps the iPhone status bar in step with the page while it dims or undims.
//
// iOS 26 WebKit paints the status bar in the CSS background color of the fixed element at the page's top edge, which is
// always .status-tint (styles.css). But it reads that color only when it builds a frame in which a fixed element was put
// in or taken out (m_needsFixedContainerEdgesUpdate, set by didAddOrRemoveViewportConstrainedObjects); a color change on
// the strip itself, like its fade with a popup's dim, is never read on its own. So while the strip is fading, this puts a
// tiny invisible fixed element (.status-nudge) in or takes it out every frame: WebKit reads the strip's color in each of
// those frames, and the bar follows the page's dim frame by frame. Each read fades in over WebKit's 0.1s from the color
// read before it (WKColorExtensionView), so the bar shows the strip one frame late; the strip leads the dim by a frame
// to make up for it (--bar-lead in styles.css). It stops one frame after the fade ends, so the final color is read too;
// at rest it costs nothing.

let strip: HTMLElement | null = null;
let nudge: HTMLElement | null = null;
let frame = 0;

function tick() {
  nudge!.hidden = !nudge!.hidden;
  // Once the strip is still, this frame has read its final color: no more frames.
  frame = strip!.getAnimations().length ? requestAnimationFrame(tick) : 0;
}

/** Has WebKit read the strip again in the next frame, and in every frame after it while the strip is fading. */
export function nudgeStatusBar() {
  if (nudge && !frame) frame = requestAnimationFrame(tick);
}

/** Starts following the strip: every fade it runs is read frame by frame. */
export function followStatusBar(el: HTMLElement) {
  strip = el;
  nudge = document.createElement('div');
  nudge.className = 'status-nudge';
  nudge.setAttribute('aria-hidden', 'true');
  nudge.hidden = true;
  el.after(nudge);
  el.addEventListener('transitionrun', nudgeStatusBar);
}
