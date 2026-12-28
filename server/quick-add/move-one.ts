import type { PlanAction, PlanTarget, QuickAddDonePlan, QuickAddMoveOnePlan } from '../../shared/quick-add.js';
import { classOccurrences, eventOccurrences, type Occurrence } from '../../shared/recurrence.js';
import { replacesMeeting } from '../../shared/replace-class.js';
import { addDays, pad, utcToZoned, weekdayOf, zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import type { SnapClass, SnapEvent, SnapWork, Snapshot } from './context.js';
import { meansEveryWeek } from './move-rule.js';
import { notesAfter } from './notes.js';
import { summarize } from './plan-add.js';
import { shortName, spanLabel } from './plan-done.js';

const LOOK_AHEAD = 60;
const HALF_HOUR_MS = 30 * 60_000;
const PART_OF_DAY = { morning: ['05:00', '09:00', '12:00'], afternoon: ['12:00', '14:00', '18:00'], evening: ['17:00', '19:00', '24:00'] } as const;

const refuse = (message: string, status = 422) => new HttpError(status, `${message}, so nothing was changed.`);
const isClass = (item: SnapClass | SnapEvent): item is SnapClass => 'patterns' in item;
const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clockOf = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
const otherHalf = (time: string) => clockOf((minuteOf(time) + 720) % 1440);

export function fits(target: PlanTarget, o: Occurrence, tz: string): boolean {
  if (target.weekdays?.length && !target.weekdays.includes(weekdayOf(o.date))) return false;
  if (!target.time) return true;
  const wanted = zonedToUtc(o.date, target.time, tz).getTime();
  return (wanted >= o.startsAt.getTime() && wanted < o.endsAt.getTime()) || Math.abs(wanted - o.startsAt.getTime()) <= HALF_HOUR_MS;
}

function likelierHalf(time: string, was: string): string {
  const away = (t: string) => Math.abs(minuteOf(t) - minuteOf(was)) + (t < '06:00' ? 1440 : 0);
  return away(otherHalf(time)) < away(time) ? otherHalf(time) : time;
}

export function destinationOf(action: PlanAction, name: string, was: { date: string; time: string }, midnight: 'next day' | 'end of day'): { date: string; time: string } {
  const { toDate, toTime, toPart, shiftDays, shiftMinutes, halfUnsaid } = action;
  if (!toDate && !toTime && !toPart && !shiftDays && !shiftMinutes) throw refuse(`Say where to move ${name} to`);
  if (shiftMinutes) {
    const minutes = minuteOf(was.time) + shiftMinutes;
    return { date: addDays(was.date, Math.floor(minutes / 1440)), time: clockOf(((minutes % 1440) + 1440) % 1440) };
  }
  const date = toDate ?? (shiftDays ? addDays(was.date, shiftDays) : was.date);
  if (toTime === '00:00' && !toDate) return midnight === 'next day' ? { date: addDays(date, 1), time: toTime } : { date, time: '23:59' };
  if (toTime) return { date, time: halfUnsaid ? likelierHalf(toTime, was.time) : toTime };
  if (toPart) {
    const [from, usual, until] = PART_OF_DAY[toPart];
    if (was.time < from || was.time >= until) return { date, time: usual };
  }
  return { date, time: was.time };
}

type Held = { o: Occurrence; done: boolean; exam?: SnapWork };

export function occurrencesOf(item: SnapClass | SnapEvent, from: string, to: string, snap: Snapshot): Held[] {
  if (isClass(item)) {
    return classOccurrences(item, from, to, snap.tz).map((o) => ({
      o,
      done: snap.completions.some((x) => x.class_id === item.id && x.occurrence_date === o.date && x.occurrence_time?.slice(0, 5) === o.time),
      exam: snap.coursework.find((w) => replacesMeeting({ ...w, duration_minutes: w.duration_minutes ?? null }, item.id, o)),
    }));
  }
  return eventOccurrences(item, from, to, snap.tz).filter((o) => o.date >= from && o.date <= to).map((o) => ({
    o,
    done: item.repeat === 'weekly' ? snap.completions.some((x) => x.event_id === item.id && x.occurrence_date === o.date) : item.is_completed,
  }));
}

const isOpen = ({ done, exam }: Held) => !done && !exam;

function pickOccurrence(item: SnapClass | SnapEvent, name: string, action: PlanAction, target: PlanTarget, snap: Snapshot): Occurrence {
  const from = target.from ?? target.to;
  const to = target.to ?? target.from;
  const day = from && to ? { from, to: to < from ? from : to } : null;
  const all = occurrencesOf(item, day?.from ?? snap.today, day?.to ?? addDays(snap.today, LOOK_AHEAD), snap);
  const ahead = all.filter(({ o }) => o.endsAt > snap.now);
  const inPlay = day ? all : ahead;
  const near = [target.time, target.time && otherHalf(target.time)].map((time) => inPlay.filter(({ o }) => fits({ ...target, time }, o, snap.tz)));
  const held = near[0].length ? near[0] : near[1];
  const open = held.filter(isOpen);
  const sameDay = !day && action.toDate && action.toTime ? open.find(({ o }) => o.date === action.toDate) : undefined;
  const pick = sameDay ?? open.find(({ o }) => o.endsAt > snap.now) ?? open[0];
  if (pick) return pick.o;
  const when = day ? ` ${spanLabel(day)}` : '';
  const exam = held.find((h) => h.exam)?.exam;
  if (exam) throw refuse(`${name} has ${exam.title} in place of class${when}`);
  if (held.length) throw refuse(`${name} is already marked done${when}`, 409);
  if (inPlay.length && target.time) throw refuse(`${name} isn’t at that time${when}`);
  if (!day) throw refuse(`${name} has nothing coming up`);
  throw refuse(isClass(item) ? `${name} doesn’t meet${when}` : `${name} isn’t${when}`);
}

const titleOf = (item: SnapClass | SnapEvent) => (isClass(item) ? item.name : item.title);

export function copyToMove(item: SnapClass | SnapEvent, action: PlanAction, target: PlanTarget, snap: Snapshot, input: string): SnapEvent | undefined {
  const title = titleOf(item);
  if (meansEveryWeek(action.said ?? input, title)) return undefined;
  const { from } = target;
  const to = target.to ?? from;
  const series = occurrencesOf(item, from ?? snap.today, to ?? addDays(snap.today, LOOK_AHEAD), snap)
    .find((h) => isOpen(h) && (!!from || h.o.endsAt > snap.now) && fits(target, h.o, snap.tz));
  if (from && series) return undefined;
  return snap.events.find((e) => {
    if (e.repeat === 'weekly' || e.title !== title || e.is_completed) return false;
    const { date } = utcToZoned(new Date(e.starts_at), snap.tz);
    const o = { itemId: e.id, date, startsAt: new Date(e.starts_at), endsAt: new Date(Date.parse(e.starts_at) + e.duration_minutes * 60_000) };
    if (!fits(target, o, snap.tz)) return false;
    return from ? date >= from && date <= (to ?? from) : o.endsAt > snap.now && (!series || o.startsAt < series.o.startsAt);
  });
}

export const hasEdits = ({ newTitle, location, color, notes, replaceNotes }: PlanAction) => !!(newTitle || location || color || notes?.length || replaceNotes);

function edited({ newTitle, location, color, notes, replaceNotes }: PlanAction): string {
  return [location && `at ${location}`, newTitle && `now ${newTitle}`, color && 'new color', (notes?.length || replaceNotes) && 'notes updated'].filter(Boolean).join(', ');
}

export function moveOne(item: SnapClass | SnapEvent, action: PlanAction, target: PlanTarget, snap: Snapshot, input: string): QuickAddMoveOnePlan {
  const { tz, today, now } = snap;
  const name = isClass(item) ? shortName(item.name) : item.title;
  const title = titleOf(item);
  if (meansEveryWeek(action.said ?? input, title) || (target.all && target.from !== target.to)) {
    throw refuse(`Quick add moves one ${isClass(item) ? 'class' : 'week'} at a time`);
  }
  const o = pickOccurrence(item, name, action, target, snap);
  const was = utcToZoned(o.startsAt, tz);
  const { date, time } = destinationOf(action, name, was, 'next day');
  const start = zonedToUtc(date, time, tz);
  const minutes = action.durationMinutes ?? (o.endsAt.getTime() - o.startsAt.getTime()) / 60_000;
  const end = new Date(start.getTime() + minutes * 60_000);
  if (occurrencesOf(item, date, date, snap).some((h) => isOpen(h) && h.o.startsAt.getTime() === start.getTime())) {
    const there = start.getTime() === o.startsAt.getTime() ? 'at that time' : `${spanLabel({ from: date, to: date })} at ${summarize({ title: '', date: today, start }, today, tz)}`;
    throw refuse(`${name} is already ${there}`, 409);
  }
  const label = (day: string, from: Date, until?: Date) => summarize({ title: day === today && was.date !== date ? 'today' : '', date: day, start: from, end: until }, today, tz);
  const to = was.date === date ? summarize({ title: '', date: today, start, end }, today, tz) : label(date, start, end);
  if (o.endsAt > now && end <= now) throw refuse(`${label(date, start) || 'That time'} has already passed`);

  const occurrence: QuickAddDonePlan = {
    action: 'done', type: isClass(item) ? 'class' : 'event', id: item.id, title, date: o.date, startsAt: o.startsAt.toISOString(), perOccurrence: true,
    ...(o.time ? { times: [o.time] } : {}), summary: `Marked done: ${name}`,
  };
  const summary = [`Moved ${name} ${label(was.date, o.startsAt)} to ${to}`, edited(action)].filter(Boolean).join(' ');
  const oldNotes = isClass(item) ? null : item.notes;
  const notes = action.notes?.length || action.replaceNotes ? notesAfter(oldNotes, [{ notes: action.notes ?? [], replace: !!action.replaceNotes }]) : oldNotes;
  const newTitle = action.newTitle?.trim() || title;
  return {
    action: 'move', type: 'event', id: item.id, title: newTitle, date, startsAt: start.toISOString(), summary, occurrence,
    added: {
      action: 'add', type: 'event', title: newTitle, kind: 'event', date, time, startsAt: start.toISOString(), durationMinutes: minutes,
      location: action.location ?? (isClass(item) ? o.location || item.location : item.location) ?? null, color: action.color ?? item.color, notes,
      link: isClass(item) ? null : item.link ?? null, class: null, filled: [], summary,
    },
  };
}
