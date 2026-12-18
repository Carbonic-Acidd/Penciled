/**
 * Apple's default UI spring as a CSS easing: no bounce (critically damped), described by its perceptual duration
 * like SwiftUI's `.spring(duration:)` / `.smooth`. With mass 1 and bounce 0, stiffness = (2π / duration)² and
 * damping = 4π / duration, so from rest x(t) = 1 − (1 + ωt)·e^(−ωt) with ω = 2π / duration.
 * The animation runs until it's within 0.1% of the end (the settling time, a bit longer than `duration`).
 */
export function springCurve(duration: number): { points: number[]; ms: number } {
  const w = (2 * Math.PI) / duration;
  const x = (t: number) => 1 - (1 + w * t) * Math.exp(-w * t);
  let settle = duration;
  while (1 - x(settle) > 0.001) settle += 0.005;
  const steps = 40;
  const points = Array.from({ length: steps + 1 }, (_, k) => (k === steps ? 1 : Math.round(x((settle * k) / steps) * 10000) / 10000));
  return { points, ms: Math.round(settle * 1000) };
}

const cache = new Map<number, { easing: string; ms: number }>();

/** The spring as `linear(…)` for Web Animations, or a close cubic-bezier where linear() isn't supported. */
export function spring(duration = 0.45): { easing: string; ms: number } {
  let s = cache.get(duration);
  if (!s) {
    const { points, ms } = springCurve(duration);
    const linear = typeof CSS !== 'undefined' && CSS.supports?.('animation-timing-function', 'linear(0, 1)');
    s = linear ? { easing: `linear(${points.join(', ')})`, ms } : { easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)', ms: Math.round(duration * 1000) };
    cache.set(duration, s);
  }
  return s;
}
