import { addDays } from '../../../shared/time';

const MOST_WEEKS = 53;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function weeksFrom(first: string, last: string): string[] {
  if (!DATE.test(first)) return [];
  const weeks: string[] = [];
  for (let date = first; date <= last && weeks.length < MOST_WEEKS; date = addDays(date, 7)) weeks.push(date);
  return weeks;
}

export function weeklyTitles(title: string, count: number): string[] {
  const typed = title.trim();
  const number = numberAt(typed);
  if (!number) return Array.from({ length: count }, () => typed);
  const name = typed.slice(0, -number.length);
  return Array.from({ length: count }, (_, i) => name + String(Number(number) + i).padStart(number.length, '0'));
}

export function numberAt(title: string): string | null {
  return title.match(/\d+$/)?.[0] ?? null;
}
