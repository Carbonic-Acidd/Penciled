import type { AnswerDay, PlanAction, QuickAddAnswer } from '../../shared/quick-add.js';
import { readQuestion, type Question } from '../../shared/question.js';
import { addDays, dateRange, daysBetween, utcToZoned, zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { atMoment, between, clockLabel, dayName, DAY_MINUTES, onDay, readTime, timeLabel, type AskedDays, type AskedHours, type AskedTime } from './asked-time.js';
import { answerItem, daysOf, entriesBetween, inOrder, isTimed, startLabel, timeOf, wholeTimeOf, type Entry } from './calendar-entries.js';
import type { Snapshot } from './context.js';
import { findSubjects, isAbout, isSubject, workKind, type Subject } from './find-entries.js';
import { shortName } from './plan-done.js';
import { clip } from './summary.js';
import { normalizeWords } from './parse-rule.js';

const SOON_DAYS = 7;
const LOOK_AHEAD = 180;
const LOOK_BACK = 180;
const LATE = 21 * 60;
const TITLE_ROOM = 80;
const LINE_ROOM = 60;
const NAME_ROOM = 36;
const BODY_LINES = 3;

export const CANT_ANSWER = 'Penciled can’t answer that one, so nothing was added.';
const cantAnswer = () => new HttpError(422, CANT_ANSWER, 'unclear');

export type Query =
  | { kind: 'agenda'; time: AskedTime | null; about: string; classesOnly: boolean; past: boolean }
  | { kind: 'due'; time: AskedTime | null; about: string; work: string; past: boolean }
  | { kind: 'next'; thing: string }
  | { kind: 'free'; time: AskedTime | null }
  | { kind: 'when'; time: AskedTime | null; about: string; subjects: Subject[]; asks: 'when' | 'where' | 'whether'; past: boolean };

type Found = { entry: Entry; date: string };
type Answer = { heading: string; picks: Found[]; lead?: string | null; summary?: string };

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const isToday = ({ days }: AskedDays, snap: Snapshot) => days.length === 1 && days[0] === snap.today;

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
  return entry.isDue || entry.startsAt.getTime() === entry.endsAt.getTime() ? entry.startsAt >= from && entry.startsAt < to : entry.startsAt < to && entry.endsAt > from;
}

const isOpen = ({ entry }: Found) => !entry.isDone;
const isAhead = (snap: Snapshot) => ({ entry }: Found) => (entry.isDue ? entry.date >= snap.today : entry.endsAt > snap.now);

function soon(snap: Snapshot): AskedDays {
  return { days: dateRange(snap.today, addDays(snap.today, SOON_DAYS)), label: 'in the next 7 days', isSaid: false };
}

function agenda(query: Extract<Query, { kind: 'agenda' }>, snap: Snapshot): Answer {
  const asked = query.time?.asked ?? { days: [snap.today], label: 'today', isSaid: false };
  const hours = query.time?.hours ?? null;
  if (hours?.isMoment && !query.classesOnly) return free({ kind: 'free', time: query.time }, snap);
  const isPast = asked.days[asked.days.length - 1] < snap.today || query.past;
  const label = timeLabel(asked, hours, snap.today);
  const all = picksOn(asked, hours, snap).filter(({ entry }) => !query.classesOnly || entry.type === 'class' || (!!entry.classId && isTimed(entry)));
  const about = query.about ? new Set(isAbout(query.about, all.map((p) => p.entry), snap)) : null;
  const matching = all.filter((p) => (!about || about.has(p.entry)) && (isPast || isOpen(p)));
  const picks = isPast ? matching : matching.filter(isAhead(snap));
  const nothing = query.classesOnly ? 'No classes' : 'Nothing';
  const left = !hours && isToday(asked, snap) && matching.length > picks.length ? ' left' : '';
  return { heading: capital(label), picks, lead: picks.length ? null : `${nothing}${left}${query.about ? ` for ${query.about}` : ''} ${onDay(label)}.` };
}

const PLURAL: Record<string, string> = { quiz: 'quizzes', exam: 'exams', project: 'projects', assignment: 'homework' };
const GENERIC_WORK = /^(?:(?:home ?|school ?|course ?)?works?|hws?|hmwk|hwk|assignments?|deadlines?)$/;

function due(query: Extract<Query, { kind: 'due' }>, snap: Snapshot): Answer {
  const asked = query.time?.asked ?? soon(snap);
  const kind = query.work && !GENERIC_WORK.test(query.work) ? workKind(query.work) : null;
  const label = timeLabel(asked, query.time?.hours ?? null, snap.today);
  const isPast = query.past || asked.days[asked.days.length - 1] < snap.today;
  const wanted = (picks: Found[]) => {
    const work = picks.filter(({ entry }) => entry.type === 'coursework' && (!kind || entry.kind === kind) && (isPast || !entry.isDone));
    const about = query.about ? new Set(isAbout(query.about, work.map((p) => p.entry), snap)) : null;
    return work.filter((p) => !about || about.has(p.entry));
  };
  const picks = wanted(picksOn(asked, query.time?.hours ?? null, snap));
  const isTest = kind === 'exam' || kind === 'quiz';
  const subject = query.about ? ` for ${query.about}` : '';
  if (picks.length) return { heading: capital(`${isTest ? PLURAL[kind] : 'due'} ${label}`), picks };
  const none = `${kind ? `No ${PLURAL[kind]}` : 'Nothing due'}${subject} ${onDay(label)}.`;
  const later = asked.isSaid ? [] : wanted(picksOn(ahead(snap), null, snap)).filter((p) => p.date > snap.today).slice(0, 1);
  return { heading: capital(label), lead: later.length ? `${none} Next up:` : none, picks: later, summary: later.length ? `${none.slice(0, -1)}. Next: ${withDay(later[0], snap)}` : none };
}

const ahead = (snap: Snapshot): AskedDays => ({ days: dateRange(snap.today, addDays(snap.today, LOOK_AHEAD)), label: '', isSaid: false });

const NEXT_KINDS: [RegExp, (entry: Entry) => boolean][] = [
  [/^(?:class|lecture)$/, (e) => e.type === 'class'],
  [/^(?:event|meeting|appointment)$/, (e) => e.type === 'event'],
];

function next({ thing }: Extract<Query, { kind: 'next' }>, snap: Snapshot): Answer {
  const isKind = NEXT_KINDS.find(([word]) => word.test(thing))?.[1];
  const kind = workKind(thing);
  const fits = isKind ?? (GENERIC_WORK.test(thing) ? (e: Entry) => e.type === 'coursework' : kind !== 'event' ? (e: Entry) => e.kind === kind : () => true);
  const pick = picksOn(ahead(snap), null, snap).find((p) => isOpen(p) && p.entry.startsAt > snap.now && fits(p.entry));
  if (!pick) return { heading: 'Next', lead: `No ${isKind || kind !== 'event' ? `${thing} ` : 'plans '}coming up.`, picks: [] };
  return { heading: capital(dayName(pick.date, snap.today)), picks: [pick], summary: `Next: ${withDay(pick, snap)}` };
}

function free({ time }: Extract<Query, { kind: 'free' }>, snap: Snapshot): Answer {
  const asked = time?.asked ?? { days: [snap.today], label: 'today', isSaid: false };
  const hours = time?.hours ?? null;
  const label = timeLabel(asked, hours, snap.today).trim();
  const busy = picksOn(asked, hours, snap).filter((p) => isTimed(p.entry) && isOpen(p) && p.entry.endsAt > snap.now);
  if (hours) {
    if (busy.length) return { heading: `Not free ${label}`, picks: busy };
    const [day] = asked.days;
    const later = hours.isMoment ? picksOn({ ...asked, days: [day] }, { ...hours, to: DAY_MINUTES }, snap).filter((p) => isTimed(p.entry) && isOpen(p)).slice(0, 1) : [];
    return { heading: `Free ${label}`, lead: later.length ? `Until ${startLabel(later[0].entry, snap.tz)}.` : null, picks: later, summary: later.length ? `Free ${label}, until ${named(later[0])} ${timeOf(later[0].entry, day, snap.tz)}` : `Free ${label}` };
  }
  if (!busy.length) {
    const dueThen = picksOn(asked, null, snap).filter((p) => p.entry.isDue && isOpen(p));
    return { heading: `Free ${label}`, picks: dueThen, summary: dueThen.length ? undefined : `Free ${label}` };
  }
  const [day] = asked.days;
  const end = Math.max(...busy.map((p) => p.entry.endsAt.getTime()));
  const { date, time: endTime } = utcToZoned(new Date(end), snap.tz);
  const endMinutes = Number(endTime.slice(0, 2)) * 60 + Number(endTime.slice(3));
  const isSimple = asked.days.length === 1 && date === day && endMinutes < LATE;
  const after = `free after ${clockLabel(endMinutes)}`;
  return { heading: capital(label), lead: isSimple ? `${capital(after)}.` : null, picks: busy, summary: isSimple ? `${capital(label)}: ${after}` : undefined };
}

function when(query: Extract<Query, { kind: 'when' }>, snap: Snapshot): Answer | null {
  const { about, asks, time, subjects } = query;
  const asked = time?.asked ?? null;
  const label = asked ? timeLabel(asked, time?.hours ?? null, snap.today) : '';
  if (!subjects.length) {
    if (asks !== 'whether') return null;
    return { heading: asked ? capital(label) : 'Nothing', lead: `No ${about} ${asked ? onDay(label) : 'coming up'}.`, picks: [] };
  }
  const isIt = (p: Found) => isSubject(subjects, p.entry);
  const upcoming = () => picksOn(ahead(snap), null, snap).filter((p) => isIt(p) && (p.entry.isDue ? p.entry.startsAt : p.entry.endsAt) > snap.now);
  const nearest = () => upcoming().find(isOpen);
  if (asked) {
    const there = picksOn(asked, time?.hours ?? null, snap).filter(isIt);
    const open = there.filter((p) => isOpen(p) || query.past || p.date < snap.today);
    if (open.length) return placed(open, asks, capital(label), snap);
    if (there.length) return { heading: capital(label), lead: `${there[0].entry.shortTitle} is marked done ${onDay(label)}.`, picks: there.slice(0, 1), summary: `${named(there[0])} is marked done ${onDay(label)}.` };
    const cls = subjects[0].type === 'class' ? subjects[0].id : null;
    const test = cls ? picksOn(asked, null, snap).filter((p) => p.entry.classId === cls && isTimed(p.entry)) : [];
    if (test.length) return { heading: capital(label), lead: `${test[0].entry.title} is in place of class.`, picks: test, summary: `${withDay(test[0], snap)}, in place of class` };
    const found = nearest();
    const none = `No ${nameOf(subjects[0], snap) || about} ${onDay(label)}.`;
    return { heading: capital(label), lead: found ? `${none} Next one:` : none, picks: found ? [found] : [], summary: found ? `${none} Next: ${withDay(found, snap)}` : none };
  }
  const found = query.past ? undefined : nearest();
  if (found) return placed([found], asks, capital(dayName(found.date, snap.today)), snap);
  const back: AskedDays = { days: dateRange(addDays(snap.today, -LOOK_BACK), addDays(snap.today, LOOK_AHEAD)), label: '', isSaid: false };
  const all = picksOn(back, null, snap).filter(isIt).sort((a, b) => inOrder(a.entry, b.entry));
  const last = all.filter((p) => p.entry.startsAt <= snap.now).at(-1) ?? all[0];
  if (!last) return { heading: 'Nothing', lead: `No ${nameOf(subjects[0], snap) || about} coming up.`, picks: [] };
  const isOver = last.entry.startsAt <= snap.now;
  const day = capital(dayName(last.date, snap.today));
  const lead = isOver ? 'That was the last one.' : 'It’s marked done.';
  return { heading: day, lead, picks: [last], summary: `${named(last)}: ${isOver ? 'last one was' : 'done,'} ${dayAndTime(last, snap)}` };
}

const nameOf = ({ type, id }: Subject, snap: Snapshot) => {
  if (type === 'class') return shortName(snap.allClasses.find((c) => c.id === id)?.name ?? '');
  return (type === 'event' ? snap.events : snap.coursework).find((x) => x.id === id)?.title;
};

function placed(picks: Found[], asks: 'when' | 'where' | 'whether', heading: string, snap: Snapshot): Answer {
  const [first] = picks;
  const { location } = first.entry;
  const isWhere = asks === 'where';
  const lead = !isWhere ? null : location ? `${capital(location)}.` : 'No place is saved for it.';
  if (picks.length > 1) return { heading, lead, picks };
  const time = dayAndTime(first, snap);
  const summary = isWhere ? `${named(first)}: ${location ?? 'no place saved'}, ${time}` : `${named(first)}: ${time}${location ? ` at ${location}` : ''}`;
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

export type Answered = { answer: QuickAddAnswer; body: string };

export function answerQuery(query: Query, snap: Snapshot): Answered | null {
  const answer = answerOf(query, snap);
  if (!answer) return null;
  const time = 'time' in query ? query.time : null;
  const isOneDay = time ? time.asked.days.length === 1 : query.kind === 'agenda' || query.kind === 'free';
  const { title, body } = worded(answer, { isOneDay, saysDue: query.kind === 'due' }, snap);
  const dates = [...new Set(answer.picks.map((p) => p.date))].sort();
  const isUnderHeading = time?.asked.days.length === 1 ? time.asked.days[0] === dates[0] : isOneDay || answer.heading === capital(dayName(dates[0] ?? snap.today, snap.today));
  const days = dates.map((date): AnswerDay => ({
    date, label: isUnderHeading && dates.length === 1 ? null : capital(dayName(date, snap.today)), items: answer.picks.filter((p) => p.date === date).map((p) => answerItem(p.entry, date, snap)),
  }));
  const items = days.flatMap((d) => d.items);
  const url = items.length === 1 ? items[0].url : `/?view=day&date=${dates[0] ?? time?.asked.days[0] ?? snap.today}`;
  return { answer: { action: 'answer', summary: title, heading: answer.heading, lead: answer.lead ?? null, days, url }, body };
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

function queryOf(question: Exclude<Question, { kind: 'other' }>, snap: Snapshot): Query {
  if (question.kind === 'next') return question;
  const isPast = 'past' in question && question.past;
  const time = readTime(question.when, { now: snap.now, tz: snap.tz, past: isPast });
  switch (question.kind) {
    case 'agenda': return { kind: 'agenda', time, about: question.about, classesOnly: question.classesOnly, past: isPast };
    case 'due': return { kind: 'due', time, about: question.about, work: question.work, past: isPast };
    case 'free': return { kind: 'free', time };
    case 'when': return { kind: 'when', time, about: question.about, subjects: findSubjects(question.about, snap), asks: question.asks, past: isPast };
  }
}

export const readAsked = (text: string) => readQuestion(normalizeWords(text));

export function answerQuestion(question: Question, snap: Snapshot): Answered | null {
  if (question.kind === 'other') return null;
  const answered = answerQuery(queryOf(question, snap), snap);
  if (answered) return answered;
  if (question.kind !== 'when' || !question.isCertain) return null;
  throw new HttpError(422, `Couldn’t find ${clip(question.about, NAME_ROOM)} on your calendar.`, 'not_found');
}

const minutesIn = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

function plannedTime({ date, toDate, time, toTime }: PlanAction, snap: Snapshot): AskedTime | null {
  const from = date ?? (time || toTime ? snap.today : null);
  if (!from) return null;
  const to = toDate && toDate > from && daysBetween(from, toDate) <= LOOK_AHEAD ? toDate : from;
  const days = dateRange(from, to);
  const label = days.length === 1 ? dayName(from, snap.today) : `${dayName(from, snap.today)} to ${dayName(to, snap.today)}`;
  const hours = time && toTime ? between(minutesIn(time), minutesIn(toTime)) : time ? atMoment(minutesIn(time)) : null;
  return { asked: { days, label, isSaid: !!date }, hours };
}

export function answerPlan(action: PlanAction, snap: Snapshot): Answered {
  const time = plannedTime(action, snap);
  const past = !!time && time.asked.days[time.asked.days.length - 1] < snap.today;
  const about = action.target?.words ?? '';
  const answered = answerQuery(plannedQuery(action, { time, past, about }, snap), snap);
  if (!answered) throw about ? new HttpError(422, `Couldn’t find ${clip(about, NAME_ROOM)} on your calendar.`, 'not_found') : cantAnswer();
  return answered;
}

function plannedQuery({ ask, kind, target }: PlanAction, { time, past, about }: { time: AskedTime | null; past: boolean; about: string }, snap: Snapshot): Query {
  switch (ask) {
    case 'agenda': return { kind: 'agenda', time, about: '', classesOnly: target?.type === 'class' && !target.ids?.length, past };
    case 'due': return { kind: 'due', time, about, work: kind && kind !== 'event' && kind !== 'assignment' ? kind : '', past };
    case 'free': return { kind: 'free', time };
    case 'when': {
      const ids = target?.ids ?? [];
      const subjects = target && ids.length ? ids.map((id) => ({ type: target.type, id })) : findSubjects(about, snap);
      return { kind: 'when', time, about, subjects, asks: 'when', past };
    }
    default: throw cantAnswer();
  }
}
