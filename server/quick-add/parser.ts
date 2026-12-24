import { stripTrigger, type QuickAddParse } from '../../shared/quick-add.js';
import { geminiEnabled } from '../gemini.js';
import type { ColorChoice } from './learned-defaults.js';
import { matchClass } from './match-class.js';
import { parseGemini } from './parse-gemini.js';
import { readRule } from './span.js';
import { splitRequests } from './split.js';

/** A class Gemini may match the sentence to (current classes only). */
export type ClassChoice = { id: string; name: string };

export type QuickAddRequest = { said: string; parsed: QuickAddParse; rule: QuickAddParse };

function ruleRequests(text: string, now: Date, tz: string, classes: ClassChoice[]): QuickAddRequest[] {
  const pieces = splitRequests(stripTrigger(text), now, tz, classes);
  return (pieces.length > 1 ? pieces : [text]).map((said) => {
    const rule = readRule(said, now, tz);
    return { said, parsed: rule, rule };
  });
}

function withRuleSpan(parsed: QuickAddParse, rule: QuickAddParse): QuickAddParse {
  if (parsed.intent !== 'done') return parsed;
  return {
    ...parsed,
    ...(rule.until ? { date: rule.date, until: rule.until } : {}),
    ...(rule.every ? { every: true } : {}),
  };
}

/** Gemini when GEMINI_API_KEY is set (falling back on any failure), chrono rules otherwise. Only Gemini picks classId and colors by meaning. */
export async function parseRequests(
  text: string, now: Date, tz: string, colors: ColorChoice[] = [], classes: ClassChoice[] = [], { rulesOnly = false }: { rulesOnly?: boolean } = {},
): Promise<QuickAddRequest[]> {
  if (rulesOnly || !geminiEnabled()) return ruleRequests(text, now, tz, classes);
  const reply = await parseGemini(text, now, tz, colors, classes);
  if (!reply) {
    return ruleRequests(text, now, tz, classes).map((r) =>
      r.rule.intent === 'add' && !r.rule.date && !r.rule.time ? { ...r, parsed: { ...r.rule, intent: 'unclear' as const } } : r,
    );
  }
  const { more, ...first } = reply;
  const items = [first, ...more];
  const requests = items.map((item) => {
    const said = items.length === 1 ? text : (item.said ?? item.title);
    const rule = readRule(said, now, tz);
    return { said, parsed: withRuleSpan(item, rule), rule };
  });
  const usable = requests.filter((r) => r.parsed.intent !== 'unclear');
  if (usable.length) return usable;
  const fallback = ruleRequests(text, now, tz, classes);
  return fallback.some((r) => r.rule.intent === 'done' && matchClass(r.said, classes)) ? fallback : requests;
}

export async function parseQuickAdd(text: string, now: Date, tz: string, colors: ColorChoice[] = [], classes: ClassChoice[] = []): Promise<QuickAddParse> {
  const [first] = await parseRequests(text, now, tz, colors, classes);
  return first.parsed;
}
