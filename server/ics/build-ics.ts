import type { Tables } from '../../shared/database.types.js';
import { completedDates, type CompletionRow } from '../../shared/completion.js';
import type { Occurrence } from '../../shared/recurrence.js';
import { replacedMeetings, slotSpan } from '../../shared/replace-class.js';
import { addDays, daysBetween, utcToZoned, weekdayOf, wholeDays, zonedToUtc } from '../../shared/time.js';
import { vtimezone } from './vtimezone.js';

// RFC 5545 feed. Recurring items use DTSTART;TZID=<IANA zone> + RRULE so they stay at the same local time
// across DST; completed occurrences become EXDATEs; completed one-off items are left out. A class meeting taken by
// an exam or quiz (done or not) is an EXDATE too, and the exam or quiz fills the meeting's slot.

export type IcsInput = {
  tz: string;
  classes: (Pick<Tables<'classes'>, 'id' | 'name' | 'location' | 'start_date' | 'end_date'> & { class_patterns: Pick<Tables<'class_patterns'>, 'id' | 'kind' | 'weekdays' | 'start_time' | 'end_time' | 'location'>[] })[];
  events: Pick<Tables<'events'>, 'id' | 'title' | 'starts_at' | 'duration_minutes' | 'repeat' | 'weekdays' | 'repeat_until' | 'timezone' | 'location' | 'notes' | 'link' | 'is_completed'>[];
  coursework: (Pick<Tables<'coursework'>, 'id' | 'title' | 'kind' | 'due_at' | 'duration_minutes' | 'details' | 'canvas_url' | 'is_completed'> & { class_id?: string; className?: string })[];
  completions: CompletionRow[];
  now?: Date;
};

const BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const MARKER_MINUTES = 15;

export function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Fold to 75 octets per line (continuations start with a space), never splitting a UTF-8 character. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = parts.length ? 74 : 75; // continuation lines lose one octet to the leading space
    if (bytes + n > limit) {
      parts.push(current);
      current = '';
      bytes = 0;
    }
    current += ch;
    bytes += n;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const localStamp = (date: string, time: string) => `${date.replace(/-/g, '')}T${time.replace(/:/g, '').padEnd(6, '0').slice(0, 6)}`;
const dateStamp = (date: string) => date.replace(/-/g, '');
const duration = (minutes: number) => `PT${minutes}M`;

function vevent(props: [string, string | null | undefined][]): string[] {
  return ['BEGIN:VEVENT', ...props.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => `${k}${k.includes(';') || k.endsWith(':') ? '' : ':'}${v}`), 'END:VEVENT'];
}

const lastSecond = (date: string, tz: string) => utcStamp(new Date(zonedToUtc(addDays(date, 1), '00:00', tz).getTime() - 1000));

/** First date on or after `from` whose weekday is in `weekdays`. */
function firstOccurrence(from: string, weekdays: number[]): string {
  let d = from;
  for (let i = 0; i < 7 && !weekdays.includes(weekdayOf(d)); i++) d = addDays(d, 1);
  return d;
}

export function buildIcs(input: IcsInput): string {
  const { tz, now = new Date() } = input;
  const stamp = utcStamp(now);
  const zones = new Map<string, string>();
  const uses = (zone: string, date: string) => {
    if (date < (zones.get(zone) ?? '9999')) zones.set(zone, date);
  };
  const lines: string[] = [];
  const head = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Penciled//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Penciled', `X-WR-TIMEZONE:${tz}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
  ];

  const slotOf = new Map<string, Occurrence>();
  for (const cls of input.classes) {
    const taken: Occurrence[] = [];
    for (const cw of input.coursework) {
      const meetings = cw.class_id ? replacedMeetings({ ...cls, patterns: cls.class_patterns }, { ...cw, class_id: cw.class_id }, tz) : [];
      if (meetings.length) slotOf.set(cw.id, { ...slotSpan(meetings)!, location: meetings[0].location || cls.location });
      taken.push(...meetings);
    }
    for (const p of cls.class_patterns.filter((x) => x.kind === 'meeting')) {
      // Completion is per meeting: only this pattern's meetings that were marked done.
      const done = completedDates(cls.id, input.completions, p.start_time);
      const first = firstOccurrence(cls.start_date, p.weekdays);
      if (first > cls.end_date) continue;
      uses(tz, first);
      const until = lastSecond(cls.end_date, tz);
      const skipped = [...done, ...taken.filter((m) => m.patternId === p.id).map((m) => m.date)];
      const exdates = [...new Set(skipped)].sort().filter((d) => d >= first && d <= cls.end_date && p.weekdays.includes(weekdayOf(d)));
      const minutes = (Date.parse(`1970-01-01T${p.end_time}Z`) - Date.parse(`1970-01-01T${p.start_time}Z`)) / 60_000;
      lines.push(...vevent([
        ['UID', `class-${p.id}@penciled`],
        ['DTSTAMP', stamp],
        ['SUMMARY', escapeText(cls.name)],
        ['LOCATION', escapeText(p.location || cls.location || '')],
        [`DTSTART;TZID=${tz}:`, localStamp(first, p.start_time)],
        ['DURATION', duration(minutes)],
        ['RRULE', `FREQ=WEEKLY;BYDAY=${p.weekdays.map((d) => BYDAY[d]).join(',')};UNTIL=${until}`],
        [`EXDATE;TZID=${tz}:`, exdates.length ? exdates.map((d) => localStamp(d, p.start_time)).join(',') : null],
        ['CATEGORIES', 'Class'],
      ]));
    }
  }

  for (const ev of input.events) {
    const start = new Date(ev.starts_at);
    const common: [string, string | null][] = [
      ['UID', `event-${ev.id}@penciled`], ['DTSTAMP', stamp], ['SUMMARY', escapeText(ev.title)],
      ['LOCATION', ev.location ? escapeText(ev.location) : null],
      ['DESCRIPTION', [ev.notes, ev.link].filter(Boolean).map((s) => escapeText(s!)).join('\\n') || null],
      ['URL', ev.link],
    ];
    const length: [string, string] = ['DURATION', duration(ev.duration_minutes)];
    const days = wholeDays(start, new Date(start.getTime() + ev.duration_minutes * 60_000), ev.timezone ?? tz);
    const dates = (from: string): [string, string][] => [
      ['DTSTART;VALUE=DATE:', dateStamp(from)], ['DTEND;VALUE=DATE:', dateStamp(addDays(from, daysBetween(days!.from, days!.to) + 1))],
    ];
    if (ev.repeat === 'weekly') {
      const zone = ev.timezone ?? tz;
      const local = utcToZoned(start, zone);
      const first = firstOccurrence(local.date, ev.weekdays);
      if (ev.repeat_until && first > ev.repeat_until) continue;
      const done = completedDates(ev.id, input.completions).filter((d) => d >= first && ev.weekdays.includes(weekdayOf(d)));
      if (days) {
        lines.push(...vevent([
          ...common, ...dates(first),
          ['RRULE', `FREQ=WEEKLY;BYDAY=${ev.weekdays.map((d) => BYDAY[d]).join(',')}${ev.repeat_until ? `;UNTIL=${dateStamp(ev.repeat_until)}` : ''}`],
          ['EXDATE;VALUE=DATE:', done.length ? done.map(dateStamp).join(',') : null],
        ]));
        continue;
      }
      uses(zone, first);
      const until = ev.repeat_until ? `;UNTIL=${lastSecond(ev.repeat_until, zone)}` : '';
      lines.push(...vevent([
        ...common, length,
        [`DTSTART;TZID=${zone}:`, localStamp(first, local.time)],
        ['RRULE', `FREQ=WEEKLY;BYDAY=${ev.weekdays.map((d) => BYDAY[d]).join(',')}${until}`],
        [`EXDATE;TZID=${zone}:`, done.length ? done.map((d) => localStamp(d, local.time)).join(',') : null],
      ]));
    } else if (!ev.is_completed) {
      lines.push(...vevent([...common, ...(days ? dates(days.from) : [length, ['DTSTART', utcStamp(start)] as [string, string]])]));
    }
  }

  for (const cw of input.coursework) {
    if (cw.is_completed) continue;
    const isExam = cw.kind === 'exam';
    const slot = slotOf.get(cw.id);
    const label = isExam || slot ? cw.title : `Due: ${cw.title}`;
    const due = new Date(Math.floor(Date.parse(cw.due_at) / 60_000) * 60_000);
    const dayEnd = zonedToUtc(addDays(utcToZoned(due, tz).date, 1), '00:00', tz).getTime();
    lines.push(...vevent([
      ['UID', `coursework-${cw.id}@penciled`], ['DTSTAMP', stamp],
      ['SUMMARY', escapeText(cw.className ? `${label} (${cw.className})` : label)],
      ['DTSTART', utcStamp(slot?.startsAt ?? due)],
      ['DURATION', duration(slot ? (slot.endsAt.getTime() - slot.startsAt.getTime()) / 60_000 : Math.min(isExam ? (cw.duration_minutes ?? 60) : MARKER_MINUTES, (dayEnd - due.getTime()) / 60_000))],
      ['LOCATION', slot?.location ? escapeText(slot.location) : null],
      ['DESCRIPTION', [cw.details, cw.canvas_url].filter(Boolean).map((s) => escapeText(s!)).join('\\n') || null],
      ['URL', cw.canvas_url], ['CATEGORIES', cw.kind[0].toUpperCase() + cw.kind.slice(1)],
    ]));
  }

  const definitions = [...zones].flatMap(([zone, date]) => vtimezone(zone, date, now));
  return [...head, ...definitions, ...lines, 'END:VCALENDAR'].map(foldLine).join('\r\n') + '\r\n';
}
