import { dayList, type QuickAddItem, type Repeats } from '../../../shared/quick-add';

const FULL_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const GROUPS: Record<string, string> = { '0123456': 'every day', '12345': 'every weekday' };

export const everyDays = (weekdays: number[]) => GROUPS[weekdays.join('')] ?? `every ${new Intl.ListFormat('en-US').format(weekdays.map((day) => FULL_NAMES[day]))}`;

export function splitSummary({ title, summary }: Pick<QuickAddItem, 'title' | 'summary'>, { weekdays }: Repeats): { what: string; when: string } {
  const days = ` ${dayList(weekdays)} `;
  const at = summary.lastIndexOf(days);
  return at < 0 ? { what: title, when: '' } : { what: summary.slice(0, at), when: summary.slice(at + days.length) };
}
