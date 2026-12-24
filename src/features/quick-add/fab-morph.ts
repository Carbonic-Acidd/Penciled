// Phone: the yellow + button and the add sheet's × are one button, and it pulls the sheet. Opening, the + lifts off its
// spot and the sheet comes up after it, catching up within the first instant; from there the two travel as one piece,
// the + turning into the ×, and settle into place together. Closing, the × carries the sheet back down, turning into a +;
// near its spot it lets go, the sheet slides on off the screen and the + settles where it lives.
//
// Motion follows Apple's guidance for fluid interfaces: everything rides a critically damped spring (no bounce, like
// SwiftUI's default .smooth spring), things that are attached move together, and either motion can be interrupted:
// closing mid-open (or a failed add reopening mid-close) starts from wherever the button and sheet are on screen.
//
// The × lives inside the sheet, so each frame its transform is its place on screen minus where the sheet has carried it.
//
// The page's dim clears with the press of the × (.leaving on the backdrop: a CSS fade over --undim, LET_GO_MS + FALL_MS,
// which the iPhone status bar runs in the same frame, styles.css), and comes back the same way if the sheet is wanted
// again mid-close. Each switch nudges the status bar at once, so WebKit reads its strip in the frame the fade starts
// (its transitionrun comes a frame later).

import { springAt } from '../../lib/spring';
import { nudgeStatusBar } from '../../lib/status-bar';
import { reducedMotion } from '../../lib/use-media-query';

// Perceptual durations in seconds, as in SwiftUI's .spring(duration:); a sheet presents in about half a second.
const OPEN_S = 0.5;
// How quickly the sheet catches up with the + on the way up (it starts just off the bottom of the screen).
const CATCH_S = 0.18;
// Dismissals run a little quicker than presentations.
const CLOSE_S = 0.4;
// Closing: the × holds the sheet this long, then the sheet falls away off the screen over FALL_MS. The dim clears over
// both (--undim in styles.css must stay their sum).
const LET_GO_MS = 110;
const FALL_MS = 230;
// The close icon is a ×; turned back 135° it is a + again.
const TURN = -135;
// Frames per second the motion is sampled at (played back with linear easing between samples).
const FPS = 60;

/** Where everything is: the sheet's slide, the button's offset from its resting place (on screen), its size and turn. */
type Pose = { sheetY: number; x: number; y: number; scale: number; turn: number };

const clamp = (t: number) => Math.min(1, Math.max(0, t));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** A critically damped spring from rest: 0 → 1, never overshooting. t in ms. */
const spring = (duration: number) => {
  const x = springAt(duration);
  return (ms: number) => x(ms / 1000);
};
/** When a spring covering `distance` px is within half a pixel of its end. */
function settleMs(duration: number, distance: number) {
  const s = spring(duration);
  let ms = 0;
  while (ms < 2000 && (1 - s(ms)) * Math.abs(distance) > 0.5) ms += 10;
  return ms;
}

let running: Animation[] = [];
let leaving: { done: Promise<void> } | null = null;

function parts() {
  const sheet = document.querySelector<HTMLElement>('.modal.add-sheet');
  const close = sheet?.querySelector<HTMLElement>('.modal-head .close');
  const icon = close?.querySelector<SVGElement>('svg');
  const backdrop = sheet?.parentElement;
  if (!sheet || !close || !icon || !backdrop || reducedMotion()) return null;
  return { sheet, close, icon, backdrop };
}
type Parts = NonNullable<ReturnType<typeof parts>>;

const matrix = (el: Element) => {
  const t = getComputedStyle(el).transform;
  return new DOMMatrix(t && t !== 'none' ? t : undefined);
};

/** Stops whatever is moving and says where it had got to (null when nothing was moving). */
function stop(p: Parts): Pose | null {
  // Only animations still showing on this sheet count (not a finished open, not the last sheet's close).
  const showing = running.some((a) => {
    const effect = a.effect as KeyframeEffect | null;
    return effect?.target?.isConnected && effect.getComputedTiming().progress != null;
  });
  if (!showing) return (running = [], null);
  const sheet = matrix(p.sheet);
  const close = matrix(p.close);
  const icon = matrix(p.icon);
  const pose = {
    sheetY: sheet.m42,
    x: close.m41,
    y: close.m42 + sheet.m42,
    scale: Math.hypot(close.a, close.b) || 1,
    turn: (Math.atan2(icon.b, icon.a) * 180) / Math.PI,
  };
  running.forEach((a) => a.cancel());
  running = [];
  // atan2 gives -180…180: keep the turn on the side the + → × motion uses.
  if (pose.turn > 45) pose.turn -= 360;
  return pose;
}

/** The pose with the + on its own spot and the sheet just off the bottom of the screen (measured with nothing moving). */
function closedPose(fab: DOMRect, p: Parts): Pose {
  const c = p.close.getBoundingClientRect();
  return {
    sheetY: Math.max(0, innerHeight - p.sheet.getBoundingClientRect().top),
    x: fab.left + fab.width / 2 - (c.left + c.width / 2),
    y: fab.top + fab.height / 2 - (c.top + c.height / 2),
    scale: fab.width / c.width,
    turn: TURN,
  };
}

/** Samples pose(ms) into keyframes for the sheet, the button and its icon, and plays them. */
function play(p: Parts, ms: number, pose: (ms: number) => Pose, fill?: FillMode) {
  const n = Math.max(2, Math.ceil((ms / 1000) * FPS));
  const poses = Array.from({ length: n + 1 }, (_, i) => pose((ms * i) / n));
  const timing: KeyframeAnimationOptions = { duration: ms, easing: 'linear', fill };
  return [
    p.sheet.animate(poses.map((q) => ({ transform: `translateY(${q.sheetY}px)` })), timing),
    p.close.animate(poses.map((q) => ({ transform: `translate(${q.x}px, ${q.y - q.sheetY}px) scale(${q.scale})` })), timing),
    p.icon.animate(poses.map((q) => ({ transform: `rotate(${q.turn}deg)` })), timing),
  ];
}

/** The + pulls the sheet up and becomes its ×. Picks up from a close that is still running. */
export function morphOpen(fab: DOMRect) {
  const p = parts();
  if (!p) return;
  const interrupted = stop(p);
  const from = interrupted ?? closedPose(fab, p);
  leaving = null;
  const s = spring(OPEN_S);
  const c = spring(CATCH_S);
  // How far below the button the sheet starts; it closes this gap fast, then rides along.
  const gap = from.sheetY - from.y;
  const pose = (ms: number): Pose => {
    const k = s(ms);
    const y = from.y * (1 - k);
    return { y, sheetY: y + gap * (1 - c(ms)), x: from.x * (1 - k), scale: lerp(from.scale, 1, k), turn: from.turn * (1 - k) };
  };
  const ms = Math.max(settleMs(OPEN_S, Math.max(Math.abs(from.y), Math.abs(from.sheetY))), settleMs(CATCH_S, gap));
  running = play(p, ms, pose);
  // Reopened mid-close: the page (and the status bar with it) dims again from however far it had cleared.
  p.backdrop.classList.remove('leaving');
  nudgeStatusBar();
}

/** The × carries the sheet down and lands as the +. Resolves once it has landed (at once without the sheet or with
 * reduced motion); rejects if the sheet is wanted again first (morphOpen). Picks up from an open that is still running. */
export function morphClose(fab: DOMRect): Promise<void> {
  if (leaving) return leaving.done;
  const p = parts();
  if (!p) return Promise.resolve();
  if (p.sheet.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  const from = stop(p) ?? { sheetY: 0, x: 0, y: 0, scale: 1, turn: 0 };
  const to = closedPose(fab, p);
  const s = spring(CLOSE_S);
  const gap0 = from.sheetY - from.y;
  const gap1 = to.sheetY - to.y;
  // Let go of the sheet, which then falls away faster and faster (it leaves moving, as a dismissed sheet does).
  const fall = (ms: number) => clamp((ms - LET_GO_MS) / FALL_MS) ** 2;
  const pose = (ms: number): Pose => {
    const k = s(ms);
    const y = lerp(from.y, to.y, k);
    return { y, sheetY: y + lerp(gap0, gap1, fall(ms)), x: lerp(from.x, to.x, k), scale: lerp(from.scale, to.scale, k), turn: lerp(from.turn, to.turn, k) };
  };
  const ms = Math.max(LET_GO_MS + FALL_MS, settleMs(CLOSE_S, to.y - from.y));
  const animations = play(p, ms, pose, 'forwards');
  p.backdrop.classList.add('leaving');
  nudgeStatusBar();
  running = animations;
  const me = {
    done: Promise.all(animations.map((a) => a.finished)).then(() => undefined).finally(() => {
      if (leaving === me) leaving = null;
    }),
  };
  leaving = me;
  return me.done;
}

/** A close is still running (the sheet is on its way down). */
export const isClosing = () => leaving !== null;
