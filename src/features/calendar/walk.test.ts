import { describe, expect, it } from 'vitest';
import { dateRange, utcToZoned, zonedToUtc } from '../../../shared/time';
import { groupByDate, type CalendarItem } from './build-items';
import { visibleRange, type View } from './range';
import { firstStop, nextStop, walkStops, type Stop, type WalkKey } from './walk';
import { loop } from './walk-mark';

const tz = 'America/New_York';
const item = (key: string, start: string, minutes: number | null, title = key): CalendarItem => {
  const startsAt = zonedToUtc(start.slice(0, 10), start.slice(11), tz);
  return {
    key, title, itemId: key, type: minutes === null ? 'assignment' : 'event', color: '#000000', date: utcToZoned(startsAt, tz).date,
    startsAt, endsAt: minutes === null ? null : new Date(startsAt.getTime() + minutes * 60_000), isMarker: minutes === null, isCompleted: false, location: null,
  };
};

function calendar(view: View, anchor: string, items: CalendarItem[]) {
  const { from, to } = visibleRange(view, anchor);
  const days = dateRange(from, to);
  const byDate = groupByDate([...items].sort((a, b) => +a.startsAt - +b.startsAt), from, to, tz);
  const stops = walkStops({ view, days, byDate, tz });
  const at = (name: string) => stops.find((s) => `${s.key} ${s.day.slice(5)}` === name)!;
  const name = (s: Stop | undefined) => s && `${s.key} ${s.day.slice(5)}`;
  return {
    names: stops.map(name),
    at,
    from: (start: string | Stop, ...keys: WalkKey[]) => {
      let stop: Stop | undefined = typeof start === 'string' ? at(start) : start;
      for (const key of keys) stop = stop && nextStop({ stops, from: stop, key, view });
      return name(stop);
    },
    first: (now: string) => name(firstStop({ stops, byDate, days, today: now.slice(0, 10), now: zonedToUtc(now.slice(0, 10), now.slice(11), tz), tz })),
  };
}

describe('walking the week', () => {
  const week = calendar('week', '2027-03-10', [
    item('trip', '2027-03-09 00:00', 3 * 1440),
    item('gym', '2027-03-08 09:00', 60),
    item('lab', '2027-03-08 15:00', 60),
    item('talk', '2027-03-09 14:00', 60),
    item('early', '2027-03-12 08:00', 60),
    item('late', '2027-03-12 15:30', 60),
    item('night', '2027-03-12 23:00', 180),
  ]);

  it('goes up and down one day, all-day bar first, and stops at its ends', () => {
    expect(week.from('gym 03-08', 'down')).toBe('lab 03-08');
    expect(week.from('gym 03-08', 'down', 'down')).toBe('lab 03-08');
    expect(week.from('talk 03-09', 'up')).toBe('trip 03-09');
    expect(week.from('talk 03-09', 'up', 'up')).toBe('trip 03-09');
  });

  it('goes sideways to the nearest time, over empty days', () => {
    expect(week.from('lab 03-08', 'right')).toBe('talk 03-09');
    expect(week.from('lab 03-08', 'right', 'left')).toBe('lab 03-08');
    expect(calendar('week', '2027-03-10', [item('a', '2027-03-08 15:00', 60), item('b', '2027-03-12 08:00', 60), item('c', '2027-03-12 15:30', 60)]).from('a 03-08', 'right')).toBe('c 03-12');
  });

  it('never goes from an all-day bar to the same bar', () => {
    expect(week.from('trip 03-09', 'right')).toBe('early 03-12');
    expect(week.from('trip 03-11', 'left')).toBe('talk 03-09');
    expect(week.from('trip 03-09', 'left')).toBe('gym 03-08');
  });

  it('counts the part after midnight as its own stop at the top of its day', () => {
    expect(week.from('late 03-12', 'right')).toBe('night 03-13');
    expect(week.from('night 03-13', 'left')).toBe('early 03-12');
  });

  it('has nothing past the edge until the next week is in', () => {
    expect(week.from('night 03-13', 'right')).toBeUndefined();
    const next = calendar('week', '2027-03-17', [item('one', '2027-03-15 01:00', 60), item('two', '2027-03-15 18:00', 60)]);
    expect(next.from(week.at('night 03-13'), 'right')).toBe('one 03-15');
    expect(next.from(week.at('late 03-12'), 'right')).toBe('two 03-15');
  });

  it('carries on from a bar that runs into the next week', () => {
    const items = [item('coop', '2027-03-01 00:00', 60 * 1440)];
    const bar = calendar('week', '2027-03-10', items);
    expect(bar.from('coop 03-09', 'right')).toBeUndefined();
    expect(calendar('week', '2027-03-17', items).from(bar.at('coop 03-13'), 'right')).toBe('coop 03-14');
  });

  it('goes through overlapping lanes left to right', () => {
    const lanes = calendar('week', '2027-03-10', [item('short', '2027-03-10 10:00', 60), item('long', '2027-03-10 10:00', 180), item('inside', '2027-03-10 11:30', 60)]);
    expect(lanes.names).toEqual(['long 03-10', 'short 03-10', 'inside 03-10']);
  });
});

describe('walking the month', () => {
  const busy = (day: string, n: number) => Array.from({ length: n }, (_, i) => item(`${day.slice(8)}-${i}`, `${day} ${10 + i}:00`, 60));
  const month = calendar('month', '2027-03-10', [
    ...busy('2027-03-08', 7), ...busy('2027-03-09', 2), ...busy('2027-03-15', 1), ...busy('2027-03-31', 1), ...busy('2027-04-02', 2),
    item('due', '2027-03-09 23:59', null), item('trip', '2027-03-18 12:00', 2 * 1440),
  ]);

  it('stops on “+N more” after the shown items, with work due first', () => {
    expect(month.names.slice(0, 8)).toEqual(['08-0 03-08', '08-1 03-08', '08-2 03-08', '08-3 03-08', 'more 03-08', 'due 03-09', '09-0 03-09', '09-1 03-09']);
  });

  it('goes sideways by position', () => {
    expect(month.from('08-1 03-08', 'right')).toBe('09-0 03-09');
    expect(month.from('more 03-08', 'right')).toBe('09-1 03-09');
    expect(month.from('09-1 03-09', 'right')).toBe('15-0 03-15');
  });

  it('goes to the row below after a day’s last item, and back up to its last', () => {
    expect(month.from('more 03-08', 'down')).toBe('15-0 03-15');
    expect(month.from('15-0 03-15', 'up')).toBe('more 03-08');
    expect(month.from('09-1 03-09', 'down')).toBe('15-0 03-15');
    expect(month.from('15-0 03-15', 'down')).toBe('31-0 03-31');
  });

  it('visits each day of a longer event', () => {
    expect(month.from('trip 03-18', 'right')).toBe('trip 03-19');
    expect(month.from('trip 03-20', 'left', 'left')).toBe('trip 03-18');
  });

  it('carries on in the next month after the last day this grid shows', () => {
    const april = calendar('month', '2027-04-01', [...busy('2027-03-31', 1), ...busy('2027-04-02', 2), ...busy('2027-04-06', 1), ...busy('2027-04-09', 3)]);
    expect(month.from('02-1 04-02', 'right')).toBeUndefined();
    expect(april.from(month.at('02-1 04-02'), 'right')).toBe('06-0 04-06');
    expect(month.from('02-1 04-02', 'down')).toBeUndefined();
    expect(april.from(month.at('02-1 04-02'), 'down')).toBe('09-0 04-09');
    expect(calendar('month', '2027-02-01', busy('2027-02-26', 2)).from(month.at('08-1 03-08'), 'left')).toBe('26-1 02-26');
  });
});

describe('the first item picked', () => {
  const items = [
    item('monday', '2027-03-08 09:00', 60), item('trip', '2027-03-10 00:00', 1440), item('class', '2027-03-10 10:00', 60),
    item('lunch', '2027-03-10 12:00', 60), item('friday', '2027-03-12 09:00', 60),
  ];
  const week = calendar('week', '2027-03-10', items);

  it('is what’s on now, else today’s next one', () => {
    expect(week.first('2027-03-10 10:30')).toBe('class 03-10');
    expect(week.first('2027-03-10 11:30')).toBe('lunch 03-10');
  });
  it('is today’s all-day one once the rest of today is over', () => {
    expect(week.first('2027-03-10 20:00')).toBe('trip 03-10');
  });
  it('is the next one on a later day once today is over', () => {
    expect(week.first('2027-03-08 20:00')).toBe('trip 03-10');
    expect(week.first('2027-03-11 20:00')).toBe('friday 03-12');
  });
  it('is the last one when nothing is left', () => {
    expect(week.first('2027-03-13 20:00')).toBe('friday 03-12');
  });
  it('is the first in view in any other period', () => {
    expect(week.first('2027-04-10 10:30')).toBe('monday 03-08');
    expect(week.first('2026-04-10 10:30')).toBe('monday 03-08');
  });
  it('is “+N more” when the month hides it', () => {
    const full = Array.from({ length: 6 }, (_, i) => item(`i${i}`, `2027-03-10 ${10 + i}:00`, 60));
    expect(calendar('month', '2027-03-10', full).first('2027-03-10 15:30')).toBe('more 03-10');
    expect(calendar('month', '2027-03-10', full).first('2027-03-10 11:30')).toBe('i1 03-10');
  });
  it('is nothing on an empty calendar', () => {
    expect(calendar('week', '2027-03-10', []).first('2027-03-10 10:30')).toBeUndefined();
  });
});

describe('the loop round the picked item', () => {
  it.each([[134, 31], [70, 270], [600, 34]])('stays inside its %ix%i box and passes its own start', (w, h) => {
    const points = [...loop(w, h).matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
    expect(points.every(([x, y]) => x > 0 && x < w && y > 0 && y < h)).toBe(true);
    expect(points.at(-1)![0]).toBeGreaterThan(points[0][0]);
  });
});
