import { addDays, daysBetween, weekdayOf } from '../../../shared/time';
import { isAllDay, type CalendarItem } from './build-items';
import { layout } from './hour-grid';
import { dueFirst, MAX_PER_DAY } from './month-view';
import { nowAt } from './now';
import type { View } from './range';

export type WalkKey = 'up' | 'down' | 'left' | 'right';
export type Stop = { kind: 'item' | 'bar' | 'more'; key: string; day: string; at: number };
export type Shown = { view: View; days: string[]; byDate: Map<string, CalendarItem[]>; tz: string };

const ABOVE_MIDNIGHT = -1;

function monthStops(items: CalendarItem[], day: string): Stop[] {
  const chips = [...items].sort(dueFirst).slice(0, MAX_PER_DAY).map(({ key }, at): Stop => ({ kind: 'item', key, day, at }));
  return items.length > MAX_PER_DAY ? [...chips, { kind: 'more', key: 'more', day, at: MAX_PER_DAY }] : chips;
}

function hourStops(items: CalendarItem[], day: string, tz: string): Stop[] {
  const allDay = (i: CalendarItem) => isAllDay(i.startsAt, i.endsAt, tz);
  return [
    ...items.filter(allDay).map(({ key }): Stop => ({ kind: 'bar', key, day, at: ABOVE_MIDNIGHT })),
    ...layout(items.filter((i) => !allDay(i)), day, tz).map(({ item, top }): Stop => ({ kind: 'item', key: item.key, day, at: top })),
  ];
}

export function walkStops({ view, days, byDate, tz }: Shown): Stop[] {
  return days.flatMap((day) => {
    const items = byDate.get(day) ?? [];
    return view === 'month' ? monthStops(items, day) : hourStops(items, day, tz);
  });
}

export function firstStop({ stops, byDate, days, today, now, tz }: Omit<Shown, 'view'> & { stops: Stop[]; today: string; now: Date }): Stop | undefined {
  if (!days.includes(today)) return stops[0];
  const items = byDate.get(today) ?? [];
  const on = nowAt(items, now, tz)?.running[0] ?? items.find((i) => i.startsAt > now)?.key ?? items.find((i) => i.endsAt && now < i.endsAt)?.key;
  const here = stops.filter((s) => s.day === today);
  if (on) return here.find((s) => s.key === on) ?? here.at(-1);
  return stops.find((s) => s.day > today) ?? stops.filter((s) => s.day <= today).at(-1);
}

function closest<T>(list: T[], distance: (one: T) => number): T | undefined {
  return list.reduce<T | undefined>((best, one) => (best === undefined || distance(one) < distance(best) ? one : best), undefined);
}

export function nextStop({ stops, from, key, view }: { stops: Stop[]; from: Stop; key: WalkKey; view: View }): Stop | undefined {
  const step = key === 'up' || key === 'left' ? -1 : 1;
  const ahead = (day: string, start: string) => daysBetween(start, day) * step;

  if (key === 'left' || key === 'right') {
    const sameBar = (s: Stop) => s.kind === 'bar' && s.key === from.key && stops.some((o) => o.key === from.key && o.day === from.day);
    const beyond = stops.filter((s) => ahead(s.day, from.day) > 0 && !sameBar(s));
    const day = closest(beyond, (s) => ahead(s.day, from.day))?.day;
    return closest(beyond.filter((s) => s.day === day), (s) => Math.abs(s.at - from.at));
  }

  const own = stops.filter((s) => s.day === from.day);
  const index = own.findIndex((s) => s.key === from.key);
  const beside = index < 0 ? undefined : own[index + step];
  if (beside || view !== 'month') return beside ?? from;

  const rowOf = (day: string) => addDays(day, -weekdayOf(day));
  const beyond = stops.filter((s) => ahead(rowOf(s.day), rowOf(from.day)) > 0);
  const row = closest(beyond, (s) => ahead(rowOf(s.day), rowOf(from.day)));
  const day = row && closest(beyond.filter((s) => rowOf(s.day) === rowOf(row.day)), (s) => Math.abs(weekdayOf(s.day) - weekdayOf(from.day)))?.day;
  return beyond.filter((s) => s.day === day).at(step === 1 ? 0 : -1);
}
