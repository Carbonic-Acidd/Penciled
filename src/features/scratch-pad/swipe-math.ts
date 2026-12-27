const SLOP = 8;
const SIDEWAYS_RATIO = 1.5;
const HOLD_MS = 400;
const LONG_SHARE = 0.4;
const FLICK_PX = 48;
const FLICK_PX_PER_MS = 0.4;
const GIVE = 0.4;
const FLICK_WINDOW_MS = 100;

export type Turn = 1 | -1;

export type Sample = { x: number; at: number };

export type Intent = 'unsure' | 'sideways' | 'other';

export function readIntent({ dx, dy, ms }: { dx: number; dy: number; ms: number }): Intent {
  if (Math.hypot(dx, dy) < SLOP) return ms > HOLD_MS ? 'other' : 'unsure';
  return ms <= HOLD_MS && Math.abs(dx) > SIDEWAYS_RATIO * Math.abs(dy) ? 'sideways' : 'other';
}

export const pastSlop = (dx: number) => dx - Math.sign(dx) * Math.min(Math.abs(dx), SLOP);

export const resist = (offset: number, width: number) => (offset * width * GIVE) / (width + GIVE * Math.abs(offset));

export const unresist = (shown: number, width: number) => (shown * width) / (GIVE * (width - Math.abs(shown)));

export function dragVelocity(samples: readonly Sample[], now: number) {
  const last = samples.at(-1);
  if (!last || now - last.at > FLICK_WINDOW_MS) return 0;
  const earlier = samples.slice(0, -1);
  const first = earlier.find((s) => last.at - s.at <= FLICK_WINDOW_MS) ?? earlier.at(-1);
  return first && last.at > first.at ? (last.x - first.x) / (last.at - first.at) : 0;
}

export function turnOnRelease({ dx, velocity, width }: { dx: number; velocity: number; width: number }): Turn | 0 {
  const by = dx < 0 ? 1 : -1;
  const far = Math.abs(dx) > width * LONG_SHARE;
  const flicked = Math.abs(dx) > FLICK_PX && -by * velocity > FLICK_PX_PER_MS;
  const pulledBack = by * velocity > FLICK_PX_PER_MS;
  return !pulledBack && (far || flicked) ? by : 0;
}
