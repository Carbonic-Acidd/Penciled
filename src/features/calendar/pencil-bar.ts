const HEIGHT = 14;
const GAP = 2.6;
const LEAN = 5;

const jitter = (seed: number, n: number, by: number) => Math.sin(seed * 12.9898 + n * 78.233) * by;
const at = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

export function shade(width: number, seed: number, offset = 0): string {
  const strokes = Math.max(1, Math.floor((width - LEAN - 2 - offset) / GAP));
  const points = Array.from({ length: strokes }, (_, n) => {
    const x = 1 + offset + n * GAP;
    const bottom = at(x + jitter(seed, n, 0.7), HEIGHT - 2.5 + jitter(seed, n + 0.3, 1.2));
    const top = at(x + LEAN + jitter(seed, n + 0.6, 0.7), 2.5 + jitter(seed, n + 0.9, 1.2));
    return `${bottom} ${top}`;
  });
  return `M${points.join(' ')}`;
}
