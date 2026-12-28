import type { PlanTarget, QuickAddPlan } from '../../shared/quick-add.js';
import { addDays, zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import type { SnapClass, SnapEvent, Snapshot } from './context.js';
import { rankClasses } from './match-class.js';
import { occurrencesOf } from './move-one.js';
import { readMove, type MoveReading } from './move-rule.js';
import { detectKind } from './parse-rule.js';
import { shortName, spanLabel } from './plan-done.js';
import { isEmpty, isNamedBy, locate, move, type Found } from './resolve.js';

const COMMAND_ONLY = /^(?:mov|resched|postpon|delay)/i;
const NAMES_AN_HOUR = /\b(?:my|the)\s+\d/i;
const SESSION_ONLY = /^(?:(?:next|class|classes|lecture|lab|recitation|seminar|discussion|section)\s*)+$/i;
const EVERYTHING = /^(?:all|every|both)\b/i;
const WEEK = 7;
const NEARBY_MINUTES = 30;

const refuse = (message: string) => new HttpError(422, `${message}, so nothing was changed.`);
const sayWhich = (names: string[]) => refuse(`${names.join(' or ')}? Say which one`);
const none: Found = { classes: [], events: [], works: [] };

function daysToTry({ from, to }: PlanTarget, today: string): { from: string; to: string }[] {
  if (from) return [{ from, to: to ?? from }];
  return Array.from({ length: WEEK }, (_, i) => ({ from: addDays(today, i), to: addDays(today, i) }));
}

function atClock(target: PlanTarget, snap: Snapshot): Found {
  for (const day of daysToTry(target, snap.today)) {
    const startsWithin = (minutes: number) => (item: SnapClass | SnapEvent) =>
      occurrencesOf(item, day.from, day.to, snap).some(({ o, done, exam }) =>
        !done && !exam && (!!target.from || o.endsAt > snap.now)
        && Math.abs(o.startsAt.getTime() - zonedToUtc(o.date, target.time!, snap.tz).getTime()) <= minutes * 60_000);
    const near = [0, NEARBY_MINUTES].map((minutes) => ({ classes: snap.allClasses.filter(startsWithin(minutes)), events: snap.events.filter(startsWithin(minutes)) }));
    const { classes, events } = near.find((n) => n.classes.length || n.events.length) ?? near[0];
    const names = [...classes.map((c) => shortName(c.name)), ...events.map((e) => e.title)];
    if (names.length > 1) throw sayWhich(names);
    if (names.length) return { ...none, classes, events };
  }
  return none;
}

function onlyClass(target: PlanTarget, snap: Snapshot): Found {
  const day = { from: target.from ?? snap.today, to: target.to ?? target.from ?? snap.today };
  const classes = snap.allClasses.filter((c) => occurrencesOf(c, day.from, day.to, snap).some(({ exam }) => !exam));
  if (classes.length > 1) throw refuse(`${classes.length} classes meet ${spanLabel(day)}. Say which one`);
  if (!classes.length) throw refuse(`No classes meet ${spanLabel(day)}`);
  return { ...none, classes };
}

function find({ action, words, verb, shape }: MoveReading, snap: Snapshot): Found | null {
  const target = action.target!;
  if (!words || (target.time && SESSION_ONLY.test(words))) {
    if (shape === 'nowhere' || (shape === 'hours' && !COMMAND_ONLY.test(verb) && !NAMES_AN_HOUR.test(action.said ?? ''))) return null;
    if (!target.time) throw refuse('Say what to move');
    const found = atClock(target, snap);
    if (isEmpty(found)) throw refuse('Couldn’t find anything at that time');
    return found;
  }
  if (EVERYTHING.test(words) && shape === 'moved') throw refuse('Quick add moves one thing at a time');
  if (SESSION_ONLY.test(words) && shape !== 'nowhere') return onlyClass(target, snap);
  const type = detectKind(words) === 'event' ? 'event' : 'coursework';
  const anyDay = { ...target, type, from: null, to: null } as const;
  const isGuess = shape !== 'moved' || (verb === 'is' && !/\binstead\b/i.test(action.said ?? ''));
  try {
    return locate(action, target.from === target.to ? { ...target, type } : anyDay, snap);
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    const isMissing = e.message.startsWith('Couldn’t find');
    const [best, next] = rankClasses(words, snap.classes);
    if (isMissing && type === 'event' && best && best.score !== next?.score) return { ...none, classes: [best.cls] };
    if (!isGuess) throw e;
    if (isMissing || !COMMAND_ONLY.test(verb) || !target.from) return null;
    return find({ action: { ...action, target: anyDay }, words, verb, shape }, snap);
  }
}

const AND = /\s*(?:,|&|\band\b)\s*/i;

function findEach(reading: MoveReading, snap: Snapshot): Found[] | null {
  const parts = reading.words.split(AND).filter(Boolean);
  if (parts.length > 1) {
    try {
      const found = parts.map((words) => find({ ...reading, words, action: { ...reading.action, target: { ...reading.action.target!, words } } }, snap));
      const ids = found.map((f) => (f ? [...f.classes, ...f.events, ...f.works][0]?.id : undefined));
      if (ids.every(Boolean) && new Set(ids).size === ids.length) return found.filter((f) => f !== null);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
    }
  }
  const found = find(reading, snap);
  return found && [found];
}

const titlesOf = ({ classes, events, works }: Found) => [...classes.map((c) => c.name), ...events.map((e) => e.title), ...works.map((w) => w.title)];

export function moveSaid(said: string, snap: Snapshot): QuickAddPlan[] | null {
  const reading = readMove(said, snap.now, snap.tz, snap.allClasses);
  const found = reading && findEach(reading, snap);
  if (!reading || !found) return null;
  const { action, words, verb, shape } = reading;
  if (shape !== 'moved' && words) {
    const isPartOfName = found.some((f) => titlesOf(f).some((title) => title.toLowerCase().includes(verb.toLowerCase())));
    if (isPartOfName || !found.every((f) => isNamedBy(words, f, snap))) return null;
  }
  return found.flatMap((f) => {
    const type = f.classes.length ? 'class' : f.events.length ? 'event' : 'coursework';
    const ids = [...f.classes, ...f.events, ...f.works].map((x) => x.id);
    return move(action, { ...action.target!, type, ids }, snap, said);
  });
}
