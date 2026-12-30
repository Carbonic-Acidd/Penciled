import { stripTrigger, type QuickAddParse } from '../../shared/quick-add.js';
import { holdDayLists } from './repeat.js';
import { readRule } from './span.js';
import { splitRequests } from './split.js';

export type ClassChoice = { id: string; name: string };

export type QuickAddRequest = { said: string; parsed: QuickAddParse; rule: QuickAddParse };

export function parseRequests(
  text: string, now: Date, tz: string, classes: ClassChoice[] = [], { geminiFailed = false }: { geminiFailed?: boolean } = {},
): QuickAddRequest[] {
  const { held, restore, refusal } = holdDayLists(stripTrigger(text));
  if (refusal) {
    const rule = { ...readRule(text, now, tz), intent: 'add' as const, refusal };
    return [{ said: text, parsed: rule, rule }];
  }
  const pieces = splitRequests(held, now, tz, classes).map(restore);
  return (pieces.length > 1 ? pieces : [text]).map((said) => {
    const rule = readRule(said, now, tz);
    const vague = geminiFailed && rule.intent === 'add' && !rule.date && !rule.time;
    return { said, parsed: vague ? { ...rule, intent: 'unclear' as const } : rule, rule };
  });
}
