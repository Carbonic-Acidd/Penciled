import { hexToHsv, PRESET_NAMES, PRESETS } from '../../shared/colors.js';

export const PLAIN_COLORS = new Map([...PRESET_NAMES.map((name, i) => [name, PRESETS[i]] as const), ['Red', '#dc2626'], ['Yellow', '#fcd056']]);

const HUES: [number, string][] = [[15, 'red'], [40, 'orange'], [65, 'yellow'], [165, 'green'], [200, 'teal'], [255, 'blue'], [300, 'purple'], [345, 'pink'], [361, 'red']];

export function hueName(hex: string): string {
  const { h, s } = hexToHsv(hex);
  return s < 0.2 ? 'gray' : HUES.find(([below]) => h < below)![1];
}

const COLOR_WORD = /\b(?:colou?r(?:ed)?|red|orange|yellow|green|blue|purple|pink|teal|mustard|slate|gr[ae]y|navy|violet|lavender|maroon|gold|turquoise|magenta|brown|black|white|indigo|cyan)\b/i;
export const namesColor = (text: string) => COLOR_WORD.test(text);
