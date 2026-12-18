import type { QuickAddParse } from '../../shared/quick-add.js';
import { geminiEnabled } from '../gemini.js';
import type { ColorChoice } from './learned-defaults.js';
import { parseGemini } from './parse-gemini.js';
import { parseRule } from './parse-rule.js';

/** A class Gemini may match the sentence to (current classes only). */
export type ClassChoice = { id: string; name: string };

/** Gemini when GEMINI_API_KEY is set (falling back on any failure), chrono rules otherwise. Only Gemini picks classId and colors by meaning. */
export async function parseQuickAdd(text: string, now: Date, tz: string, colors: ColorChoice[] = [], classes: ClassChoice[] = []): Promise<QuickAddParse> {
  if (!geminiEnabled()) return parseRule(text, now, tz);
  const parsed = await parseGemini(text, now, tz, colors, classes);
  if (parsed) return parsed;
  // Gemini is down (quota, outage): the rules can't spot gibberish, so a pocket press with no day or time adds nothing.
  const rule = parseRule(text, now, tz);
  return rule.intent === 'add' && !rule.date && !rule.time ? { ...rule, intent: 'unclear' } : rule;
}
