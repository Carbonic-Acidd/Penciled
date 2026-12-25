import type { CalendarItem } from './build-items';

type Timed = Pick<CalendarItem, 'title' | 'startsAt' | 'isMarker' | 'isCompleted'>;
type NextUp = { index: number; name: string | null; wait: string };

export function nextUp(sortedToday: Timed[], now: Date): NextUp | null {
  const next = sortedToday.find((i) => i.startsAt > now && !i.isCompleted);
  if (!next) return null;
  const index = sortedToday.findIndex((i) => i.startsAt > now);
  const minutes = Math.ceil((next.startsAt.getTime() - now.getTime()) / 60_000);
  const hours = Math.floor(minutes / 60);
  const length = [hours && `${hours} hr`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ');
  return { index, name: next === sortedToday[index] ? null : next.title, wait: `${next.isMarker ? 'due ' : ''}in ${length}` };
}
