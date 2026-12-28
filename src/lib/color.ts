import type { Hsv } from '../../shared/colors';

export { hexToHsv, type Hsv } from '../../shared/colors';

export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** '#AbC123' or 'abc123' → '#abc123'; null when it isn't a six-digit hex color. */
export function cleanHex(text: string): string | null {
  const m = text.trim().match(/^#?([0-9a-f]{6})$/i);
  return m ? `#${m[1].toLowerCase()}` : null;
}
