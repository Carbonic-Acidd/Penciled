import type { QuickAddParse } from '../../shared/quick-add';
import { geminiEnabled } from '../gemini';
import { parseGemini } from './parse-gemini';
import { parseRule } from './parse-rule';

/** Gemini when GEMINI_API_KEY is set (falling back on any failure), chrono rules otherwise. */
export async function parseQuickAdd(text: string, now: Date, tz: string): Promise<QuickAddParse> {
  if (geminiEnabled()) {
    const parsed = await parseGemini(text, now, tz);
    if (parsed) return parsed;
  }
  return parseRule(text, now, tz);
}
