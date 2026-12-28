import type { ReactNode } from 'react';
import type { RecurringEvent } from '../../../shared/recurrence';
import { addDays, daysBetween, weekdayOf } from '../../../shared/time';

export type ShowDay = (date: string, plan: RecurringEvent | null) => ReactNode;

const isClock = (t: string | null): t is string => !!t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

export const isDate = (d: string | null): d is string => {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const at = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === d;
};

export function newEventTimes({ date, start, end, today }: { date: string | null; start: string | null; end: string | null; today: string }) {
  const startDate = isDate(date) ? date : today;
  const toMidnight = end === '00:00';
  if (!isClock(start) || !isClock(end) || (!toMidnight && end <= start)) {
    return { startDate, startTime: '12:00', endDate: startDate, endTime: '13:00', multiDay: false };
  }
  return { startDate, startTime: start, endDate: toMidnight ? addDays(startDate, 1) : startDate, endTime: end, multiDay: toMidnight };
}

export function moveEndDate({ start, end, newStart }: { start: string; end: string; newStart: string }): string {
  return [start, end, newStart].every(isDate) ? addDays(end, daysBetween(start, newStart)) : end;
}

export function happensBy(start: string, weekdays: number[], until: string): boolean {
  const daysToFirst = Math.min(...weekdays.map((day) => (day - weekdayOf(start) + 7) % 7));
  return daysBetween(start, until) >= daysToFirst;
}

export const savedEventPath = (view: string | null, date: string) => `/?${view === 'week' || view === 'day' ? `view=${view}&` : ''}date=${date}`;
