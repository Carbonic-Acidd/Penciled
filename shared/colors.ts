/** Preset class/event colors, in picker order. Shared so the server can choose a class color from the same list. */
export const PRESETS = ['#2563eb', '#16a34a', '#db2777', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#64748b'];
export const PRESET_NAMES = ['Blue', 'Green', 'Pink', 'Orange', 'Purple', 'Teal', 'Mustard', 'Slate'];

export type Hsv = { h: number; s: number; v: number };

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const v = Math.max(r, g, b);
  const d = v - Math.min(r, g, b);
  let h = 0;
  if (d) h = (v === r ? ((g - b) / d) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  return { h: h < 0 ? h + 360 : h, s: v ? d / v : 0, v };
}
