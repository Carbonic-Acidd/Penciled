import { stripTrigger, type QuickAddParse } from '../../shared/quick-add.js';
import { readRule } from './span.js';
import { splitRequests } from './split.js';

export type ClassChoice = { id: string; name: string };

export type QuickAddRequest = { said: string; parsed: QuickAddParse; rule: QuickAddParse };

export function parseRequests(
  text: string, now: Date, tz: string, classes: ClassChoice[] = [], { geminiFailed = false }: { geminiFailed?: boolean } = {},
): QuickAddRequest[] {
  const pieces = splitRequests(stripTrigger(text), now, tz, classes);
  return (pieces.length > 1 ? pieces : [text]).map((said) => {
    const rule = readRule(said, now, tz);
    const vague = geminiFailed && rule.intent === 'add' && !rule.date && !rule.time;
    return { said, parsed: vague ? { ...rule, intent: 'unclear' as const } : rule, rule };
  });
}
