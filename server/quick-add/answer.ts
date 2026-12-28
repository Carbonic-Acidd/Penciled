import type { AnswerDay, PlanAction, QuickAddAnswer } from '../../shared/quick-add.js';
import { addDays, dateRange, daysBetween, utcToZoned, zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { atMoment, between, clockLabel, dayName, DAY_MINUTES, minutesOf, onDay, timeLabel, type AskedDays, type AskedHours, type AskedTime } from './asked-time.js';
import { answerItem, daysOf, entriesBetween, isTimed, startLabel, timeOf, wholeTimeOf, type Entry } from './calendar-entries.js';
import { DAYS_KNOWN_AHEAD, DAYS_KNOWN_BACK, type Snapshot } from './context.js';
import { findSubjects, isCalled, isSubject, workKind } from './find-entries.js';
import { shortName } from './plan-done.js';
import { clip } from './summary.js';
import type { Asks, Query } from './read-question.js';

const SOON_DAYS = 7;
const OVERDUE_DAYS = 14;
const LOOK_AHEAD = 180;
const LATE = 21 * 60;
const TITLE_ROOM = 80;
const LINE_ROOM = 60;
const NAME_ROOM = 36;
const BODY_LINES = 3;

export const cantAnswer = () => new HttpError(422, 'Penciled can’t answer that one, so nothing was added.', 'unclear');

type Found = { entry: Entry; date: string };
type Answer = { heading: string; picks: Found[]; lead?: string | null; summary?: string };

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function instant(date: string, minutes: number, tz: string): Date {
  if (minutes >= DAY_MINUTES) return zonedToUtc(addDays(date, 1), '00:00', tz);
  return zonedToUtc(date, `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`, tz);
}

function picksOn({ days }: AskedDays, hours: AskedHours | null, snap: Snapshot): Found[] {
  const seen = new Set<string>();
  return entriesBetween(days[0], days[days.length - 1], snap).flatMap((entry) => {
    const covered = daysOf(entry, snap.tz);
    const date = days.find((day) => covered.includes(day) && fitsHours(entry, day, hours, snap.tz));
    if (!date || seen.has(entry.key)) return [];
    seen.add(entry.key);
    return [{ entry, date }];
  });
}

function fitsHours(entry: Entry, date: string, hours: AskedHours | null, tz: string): boolean {
  if (!hours) return true;
  const [from, to] = [instant(date, hours.from, tz), instant(date, hours.to, tz)];
  return entry.isDue || entry.startsAt.getTime() === entry.endsAt.getTime() ? entry.startsAt >= from && (entry.startsAt < to || (!!hours.takesEnd && entry.startsAt.getTime() === to.getTime())) : entry.startsAt < to && entry.endsAt > from;
}

const isOpen = ({ entry }: Found) => !entry.isDone;
const isOver = ({ entry }: Found, now: Date) => (entry.isDue ? entry.startsAt : entry.endsAt) <= now;
const isPast = (asked: AskedDays, snap: Snapshot) => asked.days[asked.days.length - 1] < snap.today;
const today = (snap: Snapshot): AskedDays => ({ days: [snap.today], label: 'today' });
const ahead = (snap: Snapshot): AskedDays => ({ days: dateRange(snap.today, addDays(snap.today, LOOK_AHEAD)), label: '' });

type Of<K extends Query['kind']> = Extract<Query, { kind: K }>;

function canceled(picks: Found[], label: string): Answer {
  const names = [...new Set(picks.map(named))];
  const verb = names.length > 1 ? 'are' : 'is';
  const lead = `${names.join(', ')} ${verb} ${picks.every((p) => p.entry.type === 'coursework') ? 'marked done' : `canceled ${onDay(label)}`}.`;
  return { heading: capital(label), lead, picks, summary: lead };
}

function agenda({ time, about, subjects, classesOnly, edge, past }: Of<'agenda'>, snap: Snapshot): Answer {
  const { asked, hours } = time ?? { asked: today(snap), hours: null };
  if (hours?.isMoment && !classesOnly && !subjects) return free({ kind: 'free', time, past }, snap);
  const looksBack = past || isPast(asked, snap);
  const label = timeLabel(asked, hours, snap.today);
  const classIds = new Set(subjects?.filter((s) => s.type === 'class').map((s) => s.id));
  const matching = picksOn(asked, hours, snap).filter(({ entry }) =>
    (!classesOnly || entry.type === 'class' || (!!entry.classId && isTimed(entry))) && (!subjects || isSubject(subjects, entry) || classIds.has(entry.classId ?? '')));
  const open = matching.filter((p) => looksBack || (isOpen(p) && (p.entry.isDue ? p.entry.date >= snap.today : edge || !isOver(p, snap.now))));
  const picks = edge ? open.slice(...(edge === 'first' ? [0, 1] : [-1])) : open;
  if (picks.length) return { heading: capital(label), picks };
  const off = matching.filter((p) => !isOpen(p) && p.entry.type === 'class');
  if (classesOnly && off.length) return canceled(off, label);
  const left = !hours && asked.days[0] === snap.today && asked.days.length === 1 && matching.some(isOpen) ? ' left' : '';
  return { heading: capital(label), picks, lead: `${classesOnly ? 'No classes' : 'Nothing'}${left}${about ? ` for ${about}` : ''} ${onDay(label)}.` };
}

const PLURAL: Record<string, string> = { quiz: 'quizzes', exam: 'exams', project: 'projects', assignment: 'homework' };
const GENERIC_WORK = /^(?:(?:home ?|school ?|course ?)?works?|hws?|hmwk|hwk|assignments?|deadlines?)$/;

function due({ time, about, subjects, work, past }: Of<'due'>, snap: Snapshot): Answer {
  const hours = time?.hours ?? null;
  const kind = work && !GENERIC_WORK.test(work) ? workKind(work) : null;
  const isTest = kind === 'exam' || kind === 'quiz';
  const soon = isTest ? { ...ahead(snap), label: 'coming up' } : { days: dateRange(snap.today, addDays(snap.today, SOON_DAYS)), label: 'in the next 7 days' };
  const asked = time?.asked ?? soon;
  const label = timeLabel(asked, hours, snap.today);
  const looksBack = past || isPast(asked, snap);
  const wanted = (days: AskedDays) => picksOn(days, hours, snap).filter(({ entry }) =>
    entry.type === 'coursework' && (looksBack || !entry.isDone) && (!kind || (entry.kind === kind && isCalled(work, entry.title)))
    && (!subjects || subjects.some((s) => s.id === entry.id || s.id === entry.classId)));
  const names = kind ? (isTest && /final|midterm/.test(work) ? `${work.replace(/s$/, '')}s` : PLURAL[kind]) : '';
  const picks = wanted(asked);
  const overdue = time || isTest ? [] : wanted({ days: dateRange(addDays(snap.today, -OVERDUE_DAYS), addDays(snap.today, -1)), label: '' });
  if (picks.length || overdue.length) return { heading: capital(`${isTest ? names : 'due'} ${label}`), lead: overdue.length ? `${overdue.length} overdue.` : null, picks: [...overdue, ...picks] };
  const none = `${kind ? `No ${names}` : 'Nothing due'}${about ? ` for ${about}` : ''} ${onDay(label)}.`;
  const [later] = time ? [] : wanted(ahead(snap));
  return { heading: capital(label), lead: later ? `${none} Next up:` : none, picks: later ? [later] : [], summary: later ? `${none} Next: ${withDay(later, snap)}` : none };
}

function next({ thing, isWhere, subjects }: Of<'next'>, snap: Snapshot): Answer {
  const kind = workKind(thing);
  const fits = ({ entry }: Found) => {
    if (subjects) return isSubject(subjects, entry);
    if (/^(?:class|classes|lectures?|school)$/.test(thing)) return entry.type === 'class';
    if (/^(?:event|meeting|appointment)$/.test(thing)) return entry.type === 'event';
    if (GENERIC_WORK.test(thing)) return entry.type === 'coursework' && !isTimed(entry);
    return kind === 'event' || (entry.kind === kind && isCalled(thing, entry.title));
  };
  const pick = picksOn(ahead(snap), null, snap).find((p) => isOpen(p) && p.entry.startsAt > snap.now && fits(p));
  if (!pick) return { heading: 'Next', lead: thing ? `No ${thing} coming up.` : 'Nothing coming up.', picks: [] };
  const heading = capital(dayName(pick.date, snap.today));
  return isWhere ? placed([pick], 'where', heading, snap) : { heading, picks: [pick], summary: `Next: ${withDay(pick, snap)}` };
}

function free({ time, past }: Of<'free'>, snap: Snapshot): Answer {
  const { asked, hours } = time ?? { asked: today(snap), hours: null };
  const label = timeLabel(asked, hours, snap.today);
  const looksBack = past || isPast(asked, snap);
  const [day] = asked.days;
  if (hours && !looksBack && asked.days.length === 1 && instant(day, hours.to, snap.tz) <= snap.now) throw new HttpError(422, `${capital(label)} has already passed.`);
  const on = (when: AskedHours | null) => picksOn(asked, when, snap).filter((p) => isOpen(p) && (looksBack || p.entry.isDue || !isOver(p, snap.now)));
  const busy = on(hours).filter((p) => isTimed(p.entry));
  if (hours) {
    if (busy.length) return { heading: `Not free ${label}`, picks: busy };
    const [later] = hours.isMoment && asked.days.length === 1 ? on({ ...hours, to: DAY_MINUTES }).filter((p) => isTimed(p.entry)) : [];
    if (!later) return { heading: `Free ${label}`, picks: [], summary: `Free ${label}` };
    return { heading: `Free ${label}`, lead: `Until ${startLabel(later.entry, snap.tz)}.`, picks: [later], summary: `Free ${label}, until ${named(later)} ${timeOf(later.entry, day, snap.tz)}` };
  }
  if (!busy.length) {
    const dueThen = on(null);
    return { heading: `Free ${label}`, picks: dueThen, summary: dueThen.length ? undefined : `Free ${label}` };
  }
  const end = new Date(Math.max(...busy.map((p) => p.entry.endsAt.getTime())));
  const endMinutes = minutesOf(end, snap.tz);
  const isSimple = asked.days.length === 1 && utcToZoned(end, snap.tz).date === day && endMinutes < LATE;
  const after = `free after ${clockLabel(endMinutes)}`;
  return { heading: capital(label), lead: isSimple ? `${capital(after)}.` : null, picks: busy, summary: isSimple ? `${capital(label)}: ${after}` : undefined };
}

function when({ about, asks, time, subjects, past }: Of<'when'>, snap: Snapshot): Answer | null {
  if (!subjects?.length) return null;
  const isIt = ({ entry }: Found) => isSubject(subjects, entry);
  const name = subjects.length > 1 ? about : nameOf(subjects[0].id, snap) ?? about;
  const upcoming = picksOn(ahead(snap), null, snap).filter((p) => isIt(p) && !isOver(p, snap.now));
  const found = upcoming.find(isOpen);
  if (time) {
    const { asked, hours } = time;
    const label = timeLabel(asked, hours, snap.today);
    const there = picksOn(asked, hours, snap).filter(isIt);
    const open = there.filter((p) => isOpen(p) || past || p.date < snap.today);
    const off = there.filter((p) => !isOpen(p) && p.date >= snap.today);
    if (asks === 'canceled' && off.length) return canceled(off, off.length > 1 ? label : dayName(off[0].date, snap.today));
    if (open.length) return placed(open, asks, capital(label), snap);
    if (there.length) return canceled(there, label);
    const test = subjects[0].type === 'class' ? picksOn(asked, hours, snap).filter((p) => p.entry.classId === subjects[0].id && isTimed(p.entry)) : [];
    if (test.length) return { heading: capital(label), lead: `${test[0].entry.title} is in place of class.`, picks: test, summary: `${withDay(test[0], snap)}, in place of class` };
    const none = `No ${name} ${onDay(label)}.`;
    return { heading: capital(label), lead: found ? `${none} Next one:` : none, picks: found ? [found] : [], summary: found ? `${none} Next: ${withDay(found, snap)}` : none };
  }
  const off = upcoming[0] && !isOpen(upcoming[0]) ? upcoming[0] : null;
  if (off && (asks === 'whether' || asks === 'canceled' || !found)) return canceled([off], dayName(off.date, snap.today));
  if (found && !past) return placed([found], asks, capital(dayName(found.date, snap.today)), snap);
  const last = picksOn({ days: dateRange(addDays(snap.today, -DAYS_KNOWN_BACK), snap.today), label: '' }, null, snap).filter((p) => isIt(p) && p.entry.startsAt <= snap.now).at(-1);
  if (!last) return { heading: 'Nothing', lead: `No ${name} coming up.`, picks: [] };
  const isDone = last.entry.type === 'coursework' && last.entry.isDone;
  return { heading: capital(dayName(last.date, snap.today)), lead: isDone ? 'It’s marked done.' : 'That was the last one.', picks: [last], summary: `${named(last)}: ${isDone ? 'done,' : 'last one was'} ${dayAndTime(last, snap)}` };
}

function nameOf(id: string, snap: Snapshot): string | undefined {
  const cls = snap.allClasses.find((c) => c.id === id);
  return cls ? shortName(cls.name) : [...snap.events, ...snap.coursework].find((x) => x.id === id)?.title;
}

function placed(picks: Found[], asks: Asks, heading: string, snap: Snapshot): Answer {
  const [first] = picks;
  const { location } = first.entry;
  const isWhere = asks === 'where';
  const isLeft = asks === 'whether' && first.entry.isDue && !first.entry.isDone;
  const lead = !isWhere ? (isLeft ? 'Not marked done yet.' : null) : location ? `${capital(location)}.` : 'No place is saved for it.';
  if (picks.length > 1) return { heading, lead, picks };
  const time = dayAndTime(first, snap);
  const summary = isWhere ? `${named(first)}: ${location ?? 'no place saved'}, ${time}` : `${named(first)}: ${time}${location ? ` at ${location}` : ''}${isLeft ? ', not done yet' : ''}`;
  return { heading, lead, picks, summary };
}

const named = ({ entry }: Found) => clip(entry.shortTitle, NAME_ROOM);

function dayAndTime({ entry, date }: Found, snap: Snapshot): string {
  const away = daysBetween(snap.today, date);
  const day = away > 1 && away <= 6 ? dayName(date, snap.today).slice(0, 3) : dayName(date, snap.today);
  return `${entry.isDue ? 'due ' : ''}${day} ${wholeTimeOf(entry, date, snap.tz)}`;
}
const withDay = (pick: Found, snap: Snapshot) => `${named(pick)} ${dayAndTime(pick, snap)}`;

type Wording = { isOneDay: boolean; saysDue: boolean };

function shortly(pick: Found, { isOneDay, saysDue }: Wording, snap: Snapshot): string {
  const { entry, date } = pick;
  const isEndOfDay = entry.isDue && utcToZoned(entry.startsAt, snap.tz).time === '23:59';
  const day = isOneDay ? '' : dayName(date, snap.today).replace(/^([A-Z][a-z]{2})[a-z]+$/, '$1');
  if (saysDue && entry.startsAt < snap.now && !entry.isDone) return `${named(pick)} overdue`;
  return [named(pick), entry.isDue && !saysDue && 'due', day, !isEndOfDay && timeOf(entry, date, snap.tz)].filter(Boolean).join(' ');
}

function lines(names: string[]): string[] {
  const out: string[] = [];
  let shown = 0;
  while (shown < names.length && out.length < BODY_LINES) {
    let line = clip(names[shown], LINE_ROOM);
    shown += 1;
    while (shown < names.length && `${line}, ${names[shown]}`.length <= LINE_ROOM) line += `, ${names[shown++]}`;
    out.push(line);
  }
  return shown < names.length ? [...out.slice(0, -1), `${out.at(-1)} +${names.length - shown} more`] : out;
}

function worded({ heading, lead, picks, summary }: Answer, wording: Wording, snap: Snapshot): { title: string; body: string } {
  const names = picks.map((p) => shortly(p, wording, snap));
  if (summary) return { title: clip(summary, TITLE_ROOM), body: picks.length > 1 ? lines(names).join('\n') : '' };
  if (!names.length) return { title: clip(lead ?? heading, TITLE_ROOM), body: '' };
  let title = `${heading}: ${names[0]}`;
  let shown = 1;
  while (shown < names.length && `${title}, ${names[shown]}`.length <= TITLE_ROOM) title += `, ${names[shown++]}`;
  return { title: clip(title, TITLE_ROOM), body: lines(names.slice(shown)).join('\n') };
}

function mustBeKnown({ asked: { days } }: AskedTime, today: string): void {
  if (days[0] < addDays(today, -DAYS_KNOWN_BACK) || days[days.length - 1] > addDays(today, DAYS_KNOWN_AHEAD)) throw new HttpError(422, 'That’s too far away to look up. Nothing was added.');
}

export function answerQuery(query: Query, snap: Snapshot): QuickAddAnswer | null {
  const time = 'time' in query ? query.time : null;
  if (time) mustBeKnown(time, snap.today);
  const answer = answerOf(query, snap);
  if (!answer) return null;
  const isOneDay = time ? time.asked.days.length === 1 : query.kind === 'agenda' || query.kind === 'free';
  const { title, body } = worded(answer, { isOneDay, saysDue: query.kind === 'due' }, snap);
  const dates = [...new Set(answer.picks.map((p) => p.date))].sort();
  const isUnderHeading = time?.asked.days.length === 1 ? time.asked.days[0] === dates[0] : isOneDay || answer.heading === capital(dayName(dates[0] ?? snap.today, snap.today));
  const days = dates.map((date): AnswerDay => ({
    date, label: isUnderHeading && dates.length === 1 ? null : capital(dayName(date, snap.today)), items: answer.picks.filter((p) => p.date === date).map((p) => answerItem(p.entry, date, snap)),
  }));
  const items = days.flatMap((d) => d.items);
  const url = items.length === 1 ? items[0].url : `/?view=day&date=${dates[0] ?? time?.asked.days[0] ?? snap.today}`;
  return { action: 'answer', summary: title, body, heading: answer.heading, lead: answer.lead ?? null, days, url };
}

function answerOf(query: Query, snap: Snapshot): Answer | null {
  switch (query.kind) {
    case 'agenda': return agenda(query, snap);
    case 'due': return due(query, snap);
    case 'next': return next(query, snap);
    case 'free': return free(query, snap);
    case 'when': return when(query, snap);
    default: {
      const _exhaustive: never = query;
      return _exhaustive;
    }
  }
}

const minutesIn = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

function plannedTime({ date, toDate, time, toTime }: PlanAction, snap: Snapshot): AskedTime | null {
  const from = date ?? (time || toTime || toDate ? snap.today : null);
  if (!from) return null;
  const to = toDate && toDate > from ? toDate : from;
  if (daysBetween(from, to) > DAYS_KNOWN_AHEAD) throw cantAnswer();
  const days = dateRange(from, to);
  const label = days.length === 1 ? dayName(from, snap.today) : `${dayName(from, snap.today)} to ${dayName(to, snap.today)}`;
  const hours = time && toTime ? between(minutesIn(time), minutesIn(toTime)) : time ? atMoment(minutesIn(time)) : null;
  return { asked: { days, label }, hours };
}

export function answerPlan({ ask, kind, target, ...action }: PlanAction, snap: Snapshot): QuickAddAnswer {
  const time = plannedTime(action, snap);
  const past = !!time && isPast(time.asked, snap);
  const about = target?.words ?? '';
  const found = target?.ids?.length ? target.ids.map((id) => ({ type: target.type, id })) : findSubjects(about, snap);
  if (about && !found.length) throw new HttpError(422, `Couldn’t find ${clip(about, NAME_ROOM)} on your calendar.`, 'not_found');
  const named = { about: found.length ? nameOf(found[0].id, snap) ?? about : '', subjects: found.length ? found : null };
  const query = (): Query => {
    switch (ask) {
      case 'agenda': return { kind: 'agenda', time, classesOnly: target?.type === 'class' && !found.length, edge: null, past, ...named };
      case 'due': return { kind: 'due', time, work: kind && kind !== 'event' && kind !== 'assignment' ? kind : '', past, ...named };
      case 'free': return { kind: 'free', time, past };
      case 'when': return { kind: 'when', time, asks: 'when', past, ...named };
      default: throw cantAnswer();
    }
  };
  const answered = answerQuery(query(), snap);
  if (!answered) throw cantAnswer();
  return answered;
}
