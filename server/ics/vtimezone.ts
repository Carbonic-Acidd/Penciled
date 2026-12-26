import { addDays, tzOffset, utcToZoned, weekdayOf } from '../../shared/time.js';

type Change = { at: number; from: number; to: number };

const WEEK = 7 * 86_400_000;
const YEARS_AHEAD = 10;
const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function changesBetween(tz: string, start: number, end: number): Change[] {
  const offset = (at: number) => tzOffset(new Date(at), tz);
  const found: Change[] = [];
  let from = offset(start);
  for (let at = start; at < end; at += WEEK) {
    const to = offset(at + WEEK);
    if (to === from) continue;
    let [low, high] = [at, at + WEEK];
    while (high - low > 60_000) {
      const middle = Math.floor((low + high) / 120_000) * 60_000;
      if (offset(middle) === from) low = middle;
      else high = middle;
    }
    found.push({ at: high, from, to });
    from = to;
  }
  return found;
}

const wall = ({ at, from }: Change) => utcToZoned(new Date(at + from), 'UTC');
const signed = (offset: number) => {
  const minutes = Math.abs(offset) / 60_000;
  return `${offset < 0 ? '-' : '+'}${String(Math.floor(minutes / 60)).padStart(2, '0')}${String(minutes % 60).padStart(2, '0')}`;
};

function yearlyRule(changes: Change[], lastYear: number): string | null {
  const days = changes.map(wall);
  if (Number(days.at(-1)!.date.slice(0, 4)) !== lastYear) return null;
  const [{ date, time, weekday }] = days;
  const nth = Math.ceil(Number(date.slice(8)) / 7);
  const month = date.slice(5, 7);
  const same = days.every((d, i) =>
    d.time === time && d.weekday === weekday && d.date.slice(5, 7) === month && Number(d.date.slice(0, 4)) === Number(date.slice(0, 4)) + i
    && changes[i].from === changes[0].from && changes[i].to === changes[0].to);
  if (!same) return null;
  const on = (which: number) => `FREQ=YEARLY;BYMONTH=${Number(month)};BYDAY=${which}${BYDAY[weekdayOf(date)]}`;
  if (days.every((d) => addDays(d.date, 7).slice(5, 7) !== month)) return on(-1);
  return days.every((d) => Math.ceil(Number(d.date.slice(8)) / 7) === nth) ? on(nth) : null;
}

function observance(change: Change, rule?: string | null): string[] {
  const { date, time } = wall(change);
  const kind = change.to > change.from ? 'DAYLIGHT' : 'STANDARD';
  return [
    `BEGIN:${kind}`, `DTSTART:${date.replace(/-/g, '')}T${time.replace(':', '')}00`, ...(rule ? [`RRULE:${rule}`] : []),
    `TZOFFSETFROM:${signed(change.from)}`, `TZOFFSETTO:${signed(change.to)}`, `END:${kind}`,
  ];
}

export function vtimezone(tz: string, firstDate: string, now: Date): string[] {
  const start = Date.UTC(Number(firstDate.slice(0, 4)) - 1, 0, 1);
  const lastYear = now.getUTCFullYear() + YEARS_AHEAD - 1;
  const end = Date.UTC(lastYear + 1, 0, 1);
  const changes = changesBetween(tz, start, end);
  const forward = changes.filter((c) => c.to > c.from);
  const back = changes.filter((c) => c.to < c.from);
  const rules = forward.length && back.length ? [yearlyRule(forward, lastYear), yearlyRule(back, lastYear)] : [];
  const offset = tzOffset(new Date(start), tz);
  const first = { at: start - offset, from: offset, to: offset };
  const parts = rules.length && rules.every(Boolean)
    ? [observance(forward[0], rules[0]), observance(back[0], rules[1])]
    : changes.map((c) => observance(c));
  return ['BEGIN:VTIMEZONE', `TZID:${tz}`, ...observance(first), ...parts.flat(), 'END:VTIMEZONE'];
}
