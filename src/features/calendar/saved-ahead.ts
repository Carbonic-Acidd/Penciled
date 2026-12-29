import { useEffect } from 'react';
import { addDays, todayIn } from '../../../shared/time';
import { findCached, saveAhead, settled } from '../../lib/cache';
import { onDataChanged } from '../../lib/data-events';
import { useProfile } from '../../lib/use-profile';
import { loadRange } from './load-range';
import { shiftMonth, visibleRange } from './range';

export type DateSpan = { from: string; to: string };

const AHEAD = 'calendar-ahead';
const MONTHS_BACK = 1;
const MONTHS_AHEAD = 5;
const QUIET_MS = 5000;
const AT_MOST_EVERY_MS = 60_000;

export function aheadRange(today: string): DateSpan {
  return { from: visibleRange('month', shiftMonth(today, -MONTHS_BACK)).from, to: visibleRange('month', shiftMonth(today, MONTHS_AHEAD)).to };
}

export const aheadKey = (tz: string, { from, to }: DateSpan) => `${AHEAD}:${tz}:${from}:${to}`;

export function coversRange(key: string, { tz, from, to }: DateSpan & { tz: string }): boolean {
  const [group, zone, first, last] = key.split(':');
  return (group === 'calendar' || group === AHEAD) && zone === tz && first <= from && last >= to;
}

export function wholeMonths({ from, to }: DateSpan): DateSpan {
  const endsMonth = addDays(to, 1).endsWith('-01');
  return {
    from: from.endsWith('-01') ? from : shiftMonth(from, 1),
    to: endsMonth ? to : addDays(`${to.slice(0, 7)}-01`, -1),
  };
}

export function savedAhead(tz: string): DateSpan | null {
  const copy = findCached((k) => k.startsWith(`${AHEAD}:${tz}:`));
  if (!copy) return null;
  const [, , from, to] = copy.key.split(':');
  return wholeMonths({ from, to });
}

export function useSaveAhead(): void {
  const tz = useProfile()?.timezone;
  const month = tz && todayIn(tz).slice(0, 7);
  useEffect(() => {
    if (!tz || !month) return;
    const span = aheadRange(`${month}-01`);
    const key = aheadKey(tz, span);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const plan = (wait: number) => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await settled();
        if (stopped) return;
        const again = await saveAhead(key, () => loadRange({ ...span, tz }), AT_MOST_EVERY_MS);
        if (again && !stopped) plan(again);
      }, wait);
    };
    plan(QUIET_MS);
    const off = onDataChanged(() => plan(QUIET_MS));
    return () => {
      stopped = true;
      clearTimeout(timer);
      off();
    };
  }, [tz, month]);
}
