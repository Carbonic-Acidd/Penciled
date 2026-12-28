import {
  MAX_SPAN_DAYS, startsWithAdd, UNCLEAR_MESSAGE,
  type EditFields, type PlanAction, type PlanTarget, type QuickAddDeletePlan, type QuickAddDonePlan, type QuickAddEditPlan, type QuickAddParse, type QuickAddPlan, type QuickAddUndonePlan,
} from '../../shared/quick-add.js';
import { classOccurrences, eventOccurrences, type Occurrence } from '../../shared/recurrence.js';
import { replacesMeeting, snapToMeeting } from '../../shared/replace-class.js';
import { addDays, dateRange, daysBetween, utcToZoned, weekdayOf, zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { namesColor } from './color-names.js';
import { comingDay } from './coming-day.js';
import { isTooLong, type SnapClass, type SnapEvent, type SnapWork, type Snapshot } from './context.js';
import { matchClass } from './match-class.js';
import { copyToMove, destinationOf, fits, hasEdits, moveOne } from './move-one.js';
import { readMove } from './move-rule.js';
import { findNamed } from './named-item.js';
import { notesAfter, writeNotes } from './notes.js';
import { detectKind, doneFallback, isDoneSentence, parseRule, saysDelete } from './parse-rule.js';
import type { QuickAddRequest } from './parser.js';
import { planAdd, summarize } from './plan-add.js';
import { chooseDone, chooseMany, doneWindow, namesOnly, PAST, prepareDone, saysNotTo, shortName, spanLabel, type Candidate, type DoneInput } from './plan-done.js';
import { readRule, type DateSpan } from './span.js';

const unclear = () => new HttpError(422, UNCLEAR_MESSAGE, 'unclear');

export function resolveAction(action: PlanAction, snap: Snapshot, input: string): QuickAddPlan[] {
  switch (action.op) {
    case 'add_event':
    case 'add_coursework':
      return [resolveAdd(action, snap, input)];
    case 'mark_done':
      return markDone(action, targetOf(action), snap);
    case 'undo_done':
      return undoDone(action, targetOf(action), snap);
    case 'move':
      return addedAgain(action, snap, input) ?? move(action, targetOf(action), snap, input);
    case 'update':
      return update(action, targetOf(action), snap);
    case 'delete':
      return remove(action, targetOf(action), snap, input);
    case 'unclear':
      throw unclear();
  }
}

export function planRuleRequest({ said, parsed: given, rule }: QuickAddRequest, snap: Snapshot, rulesOnly: boolean): QuickAddPlan[] {
  if (rule.refusal) throw new HttpError(422, rule.refusal);
  let parsed = given;
  if (parsed.intent === 'unclear' && rule.intent === 'done' && matchClass(said, snap.classes)) parsed = rule;
  if (parsed.intent === 'unclear') throw unclear();
  if (parsed.intent === 'done') {
    try {
      return rule.deletes ? planDelete(said, parsed, rule, snap) : planDone(said, parsed, rule, snap);
    } catch (e) {
      const asAdd = e instanceof HttpError && e.code === 'not_found' && !rule.deletes ? doneFallback(said, snap.now, snap.tz) : null;
      if (!asAdd) throw e;
      if (asAdd.refusal) throw new HttpError(422, asAdd.refusal);
      parsed = asAdd;
    }
  }
  const date = parsed.date && comingDay(parsed.date, [said], snap.today);
  return [planAdd(said, { ...parsed, date }, rule, snap, rulesOnly)];
}

function resolveAdd(action: PlanAction, snap: Snapshot, input: string): QuickAddPlan {
  const title = action.title?.trim();
  if (!title) throw unclear();
  const coursework = action.op === 'add_coursework';
  const clauseBefore = action.said ? input.slice(0, Math.max(input.indexOf(action.said), 0)) : '';
  const parsed: QuickAddParse = {
    intent: 'add',
    title,
    kind: coursework ? (action.kind && action.kind !== 'event' ? action.kind : 'assignment') : 'event',
    classId: action.classId ?? null,
    date: comingDay(action.date ?? snap.today, [action.said ?? input, input], snap.today, { repeatWeekdays: action.repeatWeekdays ?? [], clauseBefore }),
    time: action.time ?? null,
    durationMinutes: action.durationMinutes ?? null,
    location: action.location ?? null,
    color: action.color ?? null,
    colorSaid: namesColor(input),
    notes: writeNotes(action.notes ?? []) || null,
  };
  const rule = readRule(action.said ?? input, snap.now, snap.tz);
  const repeat = !coursework && action.repeatWeekdays?.length ? { weekdays: action.repeatWeekdays, until: action.repeatUntil ?? null } : null;
  return planAdd(action.said ?? title, parsed, rule, snap, false, repeat);
}

const MOVES = /\b(?:mov|push|shift|switch|chang|reschedul|bump|postpon|delay|swap)\w*|\b(?:instead|back|now|earlier|later)\b/i;

function addedAgain(action: PlanAction, snap: Snapshot, input: string): QuickAddPlan[] | null {
  if (!startsWithAdd(input) || MOVES.test(action.said ?? input) || !action.toDate) return null;
  const { events: [event] } = byIds(targetOf(action), snap);
  if (!event || event.repeat === 'weekly') return null;
  return [resolveAdd({ op: 'add_event', said: action.said, title: event.title, date: action.toDate, time: action.toTime, color: action.color, notes: action.notes }, snap, input)];
}

function targetOf(action: PlanAction): PlanTarget {
  if (!action.target) throw unclear();
  return action.target;
}

function planDone(said: string, parsed: QuickAddParse, rule: QuickAddParse, snap: Snapshot): QuickAddDonePlan[] {
  const picks = chooseFromSnapshot(prepareDone(said, parsed, rule, snap.allClasses, snap.tz, snap.now), snap);
  return doneFromPicks(picks, snap);
}

const ALL = /\b(?:all|every)\b/i;
const whichOnes = () => new HttpError(422, 'Say which ones, so nothing was deleted.');

function isNamedBy(said: string, { classes, events, works }: Found, snap: Snapshot): boolean {
  return [...classes.map((c) => [c.name, c.name]), ...events.map((e) => [e.title]), ...works.map((w) => [w.title, classOf(w, snap)?.name])]
    .some(([title, className]) => !!title && namesOnly(said, title, className));
}

function dueWithin(works: SnapWork[], days: string[], span: DateSpan | null | undefined, snap: Snapshot) {
  const missed = days.length ? works.find((w) => !days.includes(utcToZoned(new Date(w.due_at), snap.tz).date)) : undefined;
  if (missed) throw new HttpError(422, `${missed.title} isn’t due ${spanLabel(span ?? { from: days[0], to: days[0] })}, so nothing was deleted.`);
}

function planDelete(said: string, parsed: QuickAddParse, rule: QuickAddParse, snap: Snapshot): QuickAddPlan[] {
  const args = prepareDone(said, parsed, rule, snap.allClasses, snap.tz, snap.now);
  const open = {
    ...snap,
    coursework: snap.coursework.map((c) => ({ ...c, is_completed: false })),
    events: snap.events.map((e) => ({ ...e, is_completed: false })),
  };
  try {
    if (ALL.test(said) && detectKind(said) !== 'event') throw whichOnes();
    const picks = chooseFromSnapshot(args, open);
    const [{ type, id, perOccurrence }] = picks;
    const found = byIds({ type, ids: [id] }, snap);
    const isEveryClass = type === 'class' && !args.classes.length;
    if (!isEveryClass && !isNamedBy(args.parsed.title, found, snap)) throw new HttpError(422, `Couldn’t find ${args.parsed.title} to delete.`, 'not_found');
    if (perOccurrence && args.dates.length) return doneFromPicks(picks, snap);
    if (ALL.test(said) && !perOccurrence) throw whichOnes();
    dueWithin(found.works, args.dates, args.span, snap);
    return deletePlans(found, snap);
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    const message = e.message.replaceAll('marked done', 'deleted').replaceAll('mark done', 'delete').replace('“cancel', '“delete');
    throw new HttpError(e.status, message, e.code, e.subject);
  }
}

function chooseFromSnapshot(args: ReturnType<typeof prepareDone>, snap: Snapshot): Candidate[] {
  const { from, to, workFrom, workBefore, eventsFrom, eventsBefore } = doneWindow(args);
  const between = (value: string, start: string, end: string) => Date.parse(value) >= Date.parse(start) && Date.parse(value) < Date.parse(end);
  return chooseMany({
    ...args,
    coursework: snap.coursework.filter((c) => between(c.due_at, workFrom, workBefore)),
    events: snap.events.filter((e) => Date.parse(e.starts_at) < Date.parse(eventsBefore) && (e.repeat === 'weekly' || Date.parse(e.starts_at) >= Date.parse(eventsFrom))),
    completions: snap.completions.filter((c) => c.occurrence_date >= from && c.occurrence_date <= to),
  });
}

function doneFromPicks(picks: Candidate[], snap: Snapshot): QuickAddDonePlan[] {
  if (picks.length === 1 && picks[0].done) throw new HttpError(409, `${picks[0].title} is already done.`, 'already_done', picks[0].title);
  return picks.map(({ type, id, title, date, startsAt, perOccurrence, times }) =>
    donePlan({ type, id, title, date, startsAt, perOccurrence, ...(times ? { times } : {}) }, snap));
}

function donePlan(item: Omit<QuickAddDonePlan, 'action' | 'summary'>, snap: Snapshot): QuickAddDonePlan {
  const label = item.type === 'class' ? shortName(item.title) : item.title;
  return { action: 'done', ...item, summary: summarize({ title: `Marked done: ${label}`, date: item.date }, snap.today, snap.tz) };
}

function undonePlan(item: Omit<QuickAddUndonePlan, 'action' | 'summary'>, snap: Snapshot): QuickAddUndonePlan {
  const text = item.type === 'coursework' ? `Open again: ${item.title}` : `Back on: ${item.type === 'class' ? shortName(item.title) : item.title}`;
  return { action: 'undone', ...item, summary: summarize({ title: text, date: item.date }, snap.today, snap.tz) };
}

function spanOf({ from, to }: PlanTarget): DateSpan | null {
  const start = from ?? to;
  if (!start) return null;
  const end = to && to >= start ? to : start;
  if (daysBetween(start, end) >= MAX_SPAN_DAYS) {
    throw new HttpError(422, `That’s more than ${MAX_SPAN_DAYS} days at once, so nothing was changed. Say a shorter stretch.`);
  }
  return { from: start, to: end };
}

export type Found = { classes: SnapClass[]; events: SnapEvent[]; works: SnapWork[] };

function byIds(target: PlanTarget, snap: Snapshot): Found {
  const ids = new Set(target.ids ?? []);
  const pick = <T extends { id: string }>(list: T[], type: PlanTarget['type']) => (target.type === type ? list.filter((x) => ids.has(x.id)) : []);
  return { classes: pick(snap.allClasses, 'class'), events: pick(snap.events, 'event'), works: pick(snap.coursework, 'coursework') };
}

export const isEmpty = (f: Found) => !f.classes.length && !f.events.length && !f.works.length;
const wordsOf = (action: PlanAction) => action.target?.words ?? action.title ?? action.said;

function wordsParse(words: string, text: string, target: PlanTarget): QuickAddParse {
  const span = spanOf(target);
  return {
    intent: 'done', title: words, kind: target.type === 'coursework' ? detectKind(text) : 'event',
    date: span?.from ?? null, time: null, durationMinutes: null, location: null,
    ...(span && span.to !== span.from ? { until: span.to } : {}),
    ...(span && target.all ? { every: true } : {}),
  };
}

function locate(action: PlanAction, target: PlanTarget, snap: Snapshot): Found {
  const found = byIds(target, snap);
  if (!isEmpty(found)) return found;
  const words = wordsOf(action);
  if (!words) throw unclear();
  const parsed = wordsParse(words, words, { ...target, to: target.from, all: false });
  const input: DoneInput = {
    ...prepareDone(words, parsed, parsed, snap.allClasses, snap.tz, snap.now),
    dates: target.from ? [target.from] : [],
    coursework: snap.coursework.map((c) => ({ ...c, is_completed: false })),
    events: snap.events.map((e) => ({ ...e, is_completed: false })),
    completions: [],
  };
  try {
    const { type, id } = chooseDone(input);
    return byIds({ type, ids: [id] }, snap);
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    const message = e.code === 'ambiguous' ? e.message.replace('marked done', 'changed') : `Couldn’t find ${words}, so nothing was changed.`;
    throw new HttpError(422, message);
  }
}

function nearest<T>(items: T[], endsAt: (item: T) => Date, now: Date): T[] {
  const item = items.find((x) => endsAt(x) > now) ?? items.at(-1);
  return item ? [item] : [];
}

const LOOK_BACK = 14;
const LOOK_AHEAD = 60;
const windowFor = (span: DateSpan | null, snap: Snapshot): DateSpan => span ?? { from: addDays(snap.today, -LOOK_BACK), to: addDays(snap.today, LOOK_AHEAD) };

function chosen<T>(open: T[], span: DateSpan | null, target: PlanTarget, snap: Snapshot, at: (item: T) => { date: string; endsAt: Date }): T[] {
  if (span && target.all !== false) return open;
  const near = nearest(open, (x) => at(x).endsAt, snap.now);
  if (!span) return near;
  return open.filter((x) => near.some((n) => at(n).date === at(x).date));
}

type Tally = { plans: QuickAddDonePlan[]; finished: string[]; empty: string[] };

function classDone(cls: SnapClass, target: PlanTarget, span: DateSpan | null, text: string, snap: Snapshot): Tally & { replaced?: SnapWork } {
  const { from, to } = windowFor(span, snap);
  const all = classOccurrences(cls, from, to, snap.tz).filter((o) => fits(target, o, snap.tz));
  const takenBy = (o: Occurrence) => snap.coursework.find((w) => replacesMeeting({ ...w, duration_minutes: w.duration_minutes ?? null }, cls.id, o));
  const keepPast = !span || span.from === span.to || span.to < snap.today || PAST.test(text);
  const held = all.filter((o) => !takenBy(o) && (keepPast || o.endsAt > snap.now));
  const open = held.filter((o) => !snap.completions.some((x) => x.class_id === cls.id && x.occurrence_date === o.date && x.occurrence_time?.slice(0, 5) === o.time));
  const meetings = chosen(open, span, target, snap, (o) => o);
  const plans = [...new Set(meetings.map((o) => o.date))].map((date) => {
    const day = meetings.filter((o) => o.date === date);
    return donePlan({ type: 'class', id: cls.id, title: cls.name, date, startsAt: day[0].startsAt.toISOString(), perOccurrence: true, times: day.map((o) => o.time!) }, snap);
  });
  const name = shortName(cls.name);
  return {
    plans,
    finished: held.length && !open.length ? [name] : [],
    empty: held.length ? [] : [name],
    replaced: all.length && all.every((o) => takenBy(o)) ? takenBy(all[0]) : undefined,
  };
}

function eventDone(event: SnapEvent, target: PlanTarget, span: DateSpan | null, snap: Snapshot): Tally {
  const weekly = event.repeat === 'weekly';
  const start = utcToZoned(new Date(event.starts_at), snap.tz).date;
  const { from, to } = weekly ? windowFor(span, snap) : (span ?? { from: start, to: start });
  const held = eventOccurrences(event, from, to, snap.tz).filter((o) => (!weekly || (o.date >= from && o.date <= to)) && fits(target, o, snap.tz));
  const open = held.filter((o) => (weekly ? !snap.completions.some((x) => x.event_id === event.id && x.occurrence_date === o.date) : !event.is_completed));
  const plans = chosen(open, span, target, snap, (o) => o).map((o) =>
    donePlan({ type: 'event', id: event.id, title: event.title, date: o.date, startsAt: o.startsAt.toISOString(), perOccurrence: weekly }, snap));
  return { plans, finished: held.length && !open.length ? [event.title] : [], empty: held.length ? [] : [event.title] };
}

function workDone(work: SnapWork, snap: Snapshot): Tally {
  if (work.is_completed) return { plans: [], finished: [work.title], empty: [] };
  const due = new Date(work.due_at);
  const plan = donePlan({ type: 'coursework', id: work.id, title: work.title, date: utcToZoned(due, snap.tz).date, startsAt: due.toISOString(), perOccurrence: false }, snap);
  return { plans: [plan], finished: [], empty: [] };
}

function markDone(action: PlanAction, target: PlanTarget, snap: Snapshot): QuickAddDonePlan[] {
  const found = byIds(target, snap);
  const span = spanOf(target);
  if (isEmpty(found)) {
    const words = wordsOf(action);
    if (!words) throw unclear();
    const text = action.said ?? words;
    const parsed = wordsParse(words, text, target);
    const picks = chooseFromSnapshot(prepareDone(text, parsed, parsed, snap.allClasses, snap.tz, snap.now), snap);
    return doneFromPicks(picks.filter((p) => !target.weekdays?.length || target.weekdays.includes(weekdayOf(p.date))), snap);
  }
  const text = action.said ?? '';
  const classes = found.classes.map((c) => classDone(c, target, span, text, snap));
  const tallies = [...classes, ...found.events.map((e) => eventDone(e, target, span, snap)), ...found.works.map((w) => workDone(w, snap))];
  const plans = tallies.flatMap((t) => t.plans).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  if (plans.length) return plans;
  const when = span ? ` ${spanLabel(span)}` : '';
  const finished = tallies.flatMap((t) => t.finished);
  const who = finished.length === 1 ? finished[0] : 'Those';
  if (finished.length) throw new HttpError(409, `${who} ${finished.length === 1 ? 'is' : 'are'} already done${when}.`, 'already_done', who);
  const nothing = 'so nothing was marked done.';
  if (found.classes.length > 1) throw new HttpError(422, `No classes meet${when}, ${nothing}`);
  if (found.classes.length === 1) {
    const [{ replaced, empty }] = classes;
    if (replaced && span) throw new HttpError(422, `${empty[0]} has ${replaced.title} in place of class ${spanLabel(span)}, ${nothing}`);
    const verb = span && span.from !== span.to ? 'has no classes left' : 'doesn’t meet';
    throw new HttpError(422, `${empty[0]} ${verb}${when || ' then'}, ${nothing}`);
  }
  const names = tallies.flatMap((t) => t.empty);
  throw new HttpError(422, `${names[0]} isn’t${when || ' on then'}, ${nothing}`);
}

function deletePlans({ classes, events, works }: Found, snap: Snapshot): QuickAddDeletePlan[] {
  if (classes.length) throw new HttpError(422, 'Quick add can’t delete a whole class, so nothing was deleted. Say which day to cancel, or delete it on the class’s page.');
  const plan = (type: 'event' | 'coursework', { id, title }: { id: string; title: string }, start: Date, weekly: boolean): QuickAddDeletePlan => {
    const { date } = utcToZoned(start, snap.tz);
    const summary = weekly ? `Deleted: ${title} every week` : summarize({ title: `Deleted: ${title}`, date }, snap.today, snap.tz);
    return { action: 'delete', type, id, title, date, startsAt: start.toISOString(), weekly, summary };
  };
  return [
    ...events.map((e) => plan('event', e, nextStart(e, snap), e.repeat === 'weekly')),
    ...works.map((w) => plan('coursework', w, new Date(w.due_at), false)),
  ];
}

function remove(action: PlanAction, target: PlanTarget, snap: Snapshot, input: string): QuickAddPlan[] {
  const said = action.said ?? input;
  if (saysNotTo(said)) throw new HttpError(422, 'That says not to, so nothing was deleted.');
  if (!saysDelete(input)) return markDone(action, target, snap);
  const found = locate(action, target, snap);
  if (!saysDelete(said) && (isDoneSentence(said) || !isNamedBy(parseRule(said, snap.now, snap.tz).title, found, snap))) return markDone(action, target, snap);
  const span = spanOf(target);
  if (!span && !target.weekdays?.length) return deletePlans(found, snap);
  const weekly = found.events.filter((e) => e.repeat === 'weekly');
  const once = found.events.filter((e) => e.repeat !== 'weekly');
  const missed = once.find((e) => !eventDone({ ...e, is_completed: false }, target, span, snap).plans.length);
  if (missed) throw new HttpError(422, `${missed.title} isn’t ${span ? spanLabel(span) : 'on then'}, so nothing was deleted.`);
  if (span) dueWithin(found.works, dateRange(span.from, span.to), span, snap);
  const crossOff = (type: PlanTarget['type'], items: { id: string }[]) => (items.length ? markDone(action, { ...target, type, ids: items.map((x) => x.id) }, snap) : []);
  return [...deletePlans({ classes: [], events: once, works: found.works }, snap), ...crossOff('class', found.classes), ...crossOff('event', weekly)];
}

function undoDone(action: PlanAction, target: PlanTarget, snap: Snapshot): QuickAddUndonePlan[] {
  const found = locate(action, target, snap);
  const span = spanOf(target);
  const inRange = (date: string) => !span || (date >= span.from && date <= span.to);
  const at = (p: QuickAddUndonePlan) => ({ date: p.date, endsAt: new Date(p.startsAt) });
  const names: string[] = [];
  const plans: QuickAddUndonePlan[] = [];

  for (const cls of found.classes) {
    names.push(shortName(cls.name));
    const rows = snap.completions.flatMap((row) => {
      if (row.class_id !== cls.id || !row.occurrence_time || !inRange(row.occurrence_date)) return [];
      const time = row.occurrence_time.slice(0, 5);
      const meeting = classOccurrences(cls, row.occurrence_date, row.occurrence_date, snap.tz).find((o) => o.time === time);
      const startsAt = meeting?.startsAt ?? zonedToUtc(row.occurrence_date, time, snap.tz);
      const o = { itemId: cls.id, date: row.occurrence_date, startsAt, endsAt: meeting?.endsAt ?? startsAt };
      return fits(target, o, snap.tz) ? [{ ...o, time, row: row.id }] : [];
    }).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    const meetings = chosen(rows, span, target, snap, (o) => o);
    for (const date of new Set(meetings.map((o) => o.date))) {
      const day = meetings.filter((o) => o.date === date);
      plans.push(undonePlan({
        type: 'class', id: cls.id, title: cls.name, date, startsAt: day[0].startsAt.toISOString(), perOccurrence: true,
        times: day.map((o) => o.time), completionIds: day.map((o) => o.row),
      }, snap));
    }
  }

  for (const event of found.events) {
    names.push(event.title);
    const clock = utcToZoned(new Date(event.starts_at), snap.tz);
    if (event.repeat !== 'weekly') {
      if (event.is_completed) {
        plans.push(undonePlan({ type: 'event', id: event.id, title: event.title, date: clock.date, startsAt: new Date(event.starts_at).toISOString(), perOccurrence: false }, snap));
      }
      continue;
    }
    const rows = snap.completions
      .filter((row) => row.event_id === event.id && inRange(row.occurrence_date) && (!target.weekdays?.length || target.weekdays.includes(weekdayOf(row.occurrence_date))))
      .map((row) => undonePlan({
        type: 'event', id: event.id, title: event.title, date: row.occurrence_date,
        startsAt: zonedToUtc(row.occurrence_date, clock.time, snap.tz).toISOString(), perOccurrence: true, completionIds: [row.id],
      }, snap))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    plans.push(...chosen(rows, span, target, snap, at));
  }

  for (const work of found.works) {
    names.push(work.title);
    if (!work.is_completed) continue;
    const due = new Date(work.due_at);
    plans.push(undonePlan({ type: 'coursework', id: work.id, title: work.title, date: utcToZoned(due, snap.tz).date, startsAt: due.toISOString(), perOccurrence: false }, snap));
  }

  if (!plans.length) throw new HttpError(409, `${names[0]} isn’t marked done.`);
  return plans;
}

const IMPORTED = ['canvas', 'syllabus'];
const classOf = (work: SnapWork, snap: Snapshot) => snap.allClasses.find((c) => c.id === work.class_id);
const workLabel = (work: SnapWork, snap: Snapshot) => {
  const cls = classOf(work, snap);
  return cls ? `${work.title} (${shortName(cls.name)})` : work.title;
};
const editedFlag = (item: { source: string; is_edited: boolean }): { set: EditFields; before: EditFields } =>
  IMPORTED.includes(item.source) ? { set: { is_edited: true }, before: { is_edited: item.is_edited } } : { set: {}, before: {} };

export function move(action: PlanAction, target: PlanTarget, snap: Snapshot, input: string): QuickAddPlan[] {
  const given = byIds(target, snap);
  const saidWords = wordsOf(action);
  const words = (isEmpty(given) && saidWords && readMove(saidWords, snap.now, snap.tz, snap.allClasses)?.words) || saidWords;
  if (isEmpty(given) && !words) throw unclear();
  const found = isEmpty(given) ? findNamed(words!, target, snap) : given;
  if (isEmpty(found)) throw new HttpError(422, `Couldn’t find ${words}, so nothing was changed.`);
  const { works } = found;
  const said = action.said ?? input;
  const toDate = action.toDate && comingDay(action.toDate, [said.split(/\bto\b/i).at(-1) ?? said, said, input], snap.today);
  const several = [...found.classes, ...found.events.filter((e) => e.repeat === 'weekly')];
  if (several.length > 1) throw new HttpError(422, `${several.slice(0, 2).map((x) => ('patterns' in x ? shortName(x.name) : x.title)).join(' or ')}? Say which one, so nothing was changed.`);
  const copy = several.length ? copyToMove(several[0], { ...action, toDate }, target, snap, input) : undefined;
  const classes = copy ? [] : found.classes;
  const events = copy ? [copy] : found.events;
  const { toTime } = action;
  const destination = (name: string, iso: string, midnight: 'next day' | 'end of day') => {
    const was = utcToZoned(new Date(iso), snap.tz);
    return { was, ...destinationOf({ ...action, toDate }, name, was, midnight) };
  };
  const moved = (name: string, before: string, after: Date) => {
    if (after.getTime() === Date.parse(before)) throw new HttpError(409, `${name} is already at that time.`);
  };

  return [
    ...(copy && hasEdits(action) ? update({ ...action, op: 'update', title: action.newTitle, durationMinutes: null }, { type: 'event', ids: [copy.id] }, snap) : []),
    ...classes.map((cls) => moveOne(cls, { ...action, toDate }, target, snap, input)),
    ...events.map((event): QuickAddPlan => {
      if (event.repeat === 'weekly') return moveOne(event, { ...action, toDate }, target, snap, input);
      const { date, time } = destination(event.title, event.starts_at, 'next day');
      const resized = action.durationMinutes && action.durationMinutes !== event.duration_minutes ? action.durationMinutes : null;
      const start = zonedToUtc(date, time, snap.tz);
      moved(event.title, event.starts_at, start);
      return {
        action: 'move', type: 'event', id: event.id, title: event.title, date, startsAt: start.toISOString(),
        set: { starts_at: start.toISOString(), ...(resized ? { duration_minutes: resized } : {}) },
        before: { starts_at: new Date(event.starts_at).toISOString(), ...(resized ? { duration_minutes: event.duration_minutes } : {}) },
        summary: summarize({ title: `Moved ${event.title} to`, date, start, end: resized ? new Date(start.getTime() + resized * 60_000) : null }, snap.today, snap.tz),
      };
    }),
    ...works.map((work): QuickAddEditPlan => {
      const { was, date, time } = destination(work.title, work.due_at, work.kind === 'exam' ? 'next day' : 'end of day');
      const given = zonedToUtc(date, time, snap.tz);
      const cls = classOf(work, snap);
      const duration = work.duration_minutes ?? null;
      const hadMeeting = cls ? classOccurrences(cls, was.date, was.date, snap.tz) : [];
      const outsideClass = work.source !== 'canvas' && hadMeeting.length > 0
        && !hadMeeting.some((o) => replacesMeeting({ ...work, duration_minutes: duration }, work.class_id, o));
      const slot = cls ? snapToMeeting({ kind: work.kind, due_at: given.toISOString(), duration_minutes: duration }, cls, snap.tz, !!toTime || outsideClass) : null;
      const due = slot ? new Date(slot.due_at) : given;
      moved(work.title, work.due_at, due);
      const edited = editedFlag(work);
      const resized = slot && slot.duration_minutes !== null && slot.duration_minutes !== duration ? slot.duration_minutes : null;
      const length = resized ?? duration;
      return {
        action: 'move', type: 'coursework', id: work.id, title: work.title, date: utcToZoned(due, snap.tz).date, startsAt: due.toISOString(),
        set: { due_at: due.toISOString(), ...(resized ? { duration_minutes: resized } : {}), ...edited.set },
        before: { due_at: new Date(work.due_at).toISOString(), ...(resized ? { duration_minutes: duration } : {}), ...edited.before },
        summary: summarize({
          title: `Moved ${workLabel(work, snap)} to`, date, start: due, end: work.kind === 'exam' && length ? new Date(due.getTime() + length * 60_000) : null,
        }, snap.today, snap.tz),
      };
    }),
  ];
}

function changes(wanted: EditFields, current: EditFields) {
  const set: EditFields = {};
  const before: EditFields = {};
  const keep = <K extends keyof EditFields>(key: K) => {
    if (wanted[key] === undefined || wanted[key] === current[key]) return;
    set[key] = wanted[key];
    before[key] = current[key];
  };
  for (const key of ['title', 'location', 'duration_minutes', 'color', 'notes', 'progress'] as const) keep(key);
  return { set, before };
}

function describe(title: string, set: EditFields): string {
  if (set.title && Object.keys(set).length === 1) return `Renamed ${title} to ${set.title}`;
  const parts = [
    set.title && `now ${set.title}`,
    set.location && `at ${set.location}`,
    set.duration_minutes && `${set.duration_minutes} min`,
    set.color && 'new color',
    set.notes !== undefined && (set.notes ? 'notes updated' : 'notes cleared'),
    set.progress != null && `${set.progress}%`,
  ].filter(Boolean);
  return `${title}: ${parts.join(', ')}`;
}

function nextStart(event: SnapEvent, snap: Snapshot): Date {
  const next = event.repeat === 'weekly' ? eventOccurrences(event, snap.today, addDays(snap.today, LOOK_AHEAD), snap.tz)[0] : undefined;
  return next?.startsAt ?? new Date(event.starts_at);
}

function update(action: PlanAction, target: PlanTarget, snap: Snapshot): QuickAddEditPlan[] {
  const classError = () => new HttpError(422, 'Quick add can’t change a class yet, so nothing was changed.');
  if (target.type === 'class') throw classError();
  const { events, works, classes } = locate(action, target, snap);
  if (classes.length) throw classError();
  const wanted: EditFields = {
    title: action.title?.trim() || undefined,
    location: action.location ?? undefined,
    duration_minutes: action.durationMinutes ?? undefined,
    color: action.color ?? undefined,
    progress: action.progress ?? undefined,
  };
  const { replaceNotes } = action;
  const added = action.notes ?? [];
  const edit = { notes: added, replace: !!replaceNotes };
  const edited = added.length || replaceNotes ? { noteEdits: [edit] } : {};
  const notesFor = (name: string, current: string | null): string | null | undefined => {
    if (!added.length && !replaceNotes) return undefined;
    if (replaceNotes && added.length && isTooLong(current)) throw new HttpError(422, `The notes on ${name} are too long to change here, so nothing was changed. Open it to edit them.`);
    return notesAfter(current, [edit]);
  };
  if (!added.length && !replaceNotes && Object.values(wanted).every((v) => v === undefined)) throw new HttpError(422, 'Say what to change, so nothing was changed.');
  const same = (name: string) => new HttpError(409, `${name} is already that way.`);

  return [
    ...events.map((event): QuickAddEditPlan => {
      if (wanted.progress !== undefined) throw new HttpError(422, 'Only projects have progress, so nothing was changed.');
      const { set, before } = changes({ ...wanted, notes: notesFor(event.title, event.notes) }, {
        title: event.title, location: event.location, duration_minutes: event.duration_minutes, color: event.color, notes: event.notes,
      });
      if (!Object.keys(set).length) throw same(event.title);
      const start = nextStart(event, snap);
      return {
        action: 'update', type: 'event', id: event.id, title: set.title ?? event.title, date: utcToZoned(start, snap.tz).date,
        startsAt: start.toISOString(), set, before, ...edited, summary: describe(event.title, set),
      };
    }),
    ...works.map((work): QuickAddEditPlan => {
      if (wanted.progress !== undefined && work.kind !== 'project') throw new HttpError(422, 'Only projects have progress, so nothing was changed.');
      if (wanted.location !== undefined || wanted.color !== undefined) throw new HttpError(422, 'Only events have a place or their own color, so nothing was changed.');
      if (wanted.duration_minutes !== undefined && work.kind !== 'exam') throw new HttpError(422, 'Only events and exams have a length, so nothing was changed.');
      const { set, before } = changes({ ...wanted, notes: notesFor(work.title, work.details) }, {
        title: work.title, duration_minutes: work.duration_minutes ?? null, notes: work.details, progress: work.progress,
      });
      if (!Object.keys(set).length) throw same(work.title);
      const flag = set.title !== undefined || set.duration_minutes !== undefined || set.notes !== undefined ? editedFlag(work) : { set: {}, before: {} };
      const due = new Date(work.due_at);
      return {
        action: 'update', type: 'coursework', id: work.id, title: set.title ?? work.title, date: utcToZoned(due, snap.tz).date,
        startsAt: due.toISOString(), set: { ...set, ...flag.set }, before: { ...before, ...flag.before }, ...edited, summary: describe(work.title, set),
      };
    }),
  ];
}
