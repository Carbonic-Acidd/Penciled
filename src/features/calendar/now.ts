import { useEffect, useReducer } from 'react';
import { isAllDay, type CalendarItem } from './build-items';

type Timed = Pick<CalendarItem, 'key' | 'startsAt' | 'endsAt'>;
export type NowAt = { running: string[]; gap: number | null };

export function nowAt(sortedToday: Timed[], now: Date, tz: string): NowAt | null {
  const timed = sortedToday.filter((i) => !isAllDay(i.startsAt, i.endsAt, tz));
  if (!timed.length) return null;
  const running = timed.filter((i) => i.endsAt && i.startsAt <= now && now < i.endsAt).map((i) => i.key);
  if (running.length) return { running, gap: null };
  const next = sortedToday.findIndex((i) => i.startsAt > now);
  return { running: [], gap: next === -1 ? sortedToday.length : next };
}

export function useNow(): Date {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const waitForMinute = () => {
      timer = setTimeout(() => {
        tick();
        waitForMinute();
      }, 60_000 - (Date.now() % 60_000));
    };
    const onShow = () => document.visibilityState === 'visible' && tick();
    waitForMinute();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);
  return new Date();
}
