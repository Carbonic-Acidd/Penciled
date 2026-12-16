import type { QuickAddParse } from '../../shared/quick-add.js';
import { geminiEnabled } from '../gemini.js';
import type { ColorChoice } from './learned-defaults.js';
import { parseGemini } from './parse-gemini.js';
import { parseRule } from './parse-rule.js';

/** Gemini when GEMINI_API_KEY is set (falling back on any failure), chrono rules otherwise. Only Gemini picks colors. */
export async function parseQuickAdd(text: string, now: Date, tz: string, colors: ColorChoice[] = []): Promise<QuickAddParse> {
  if (geminiEnabled()) {
    const parsed = await parseGemini(text, now, tz, colors);
    if (parsed) return parsed;
  }
  return parseRule(text, now, tz);
}
