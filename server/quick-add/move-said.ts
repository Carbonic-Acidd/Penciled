import type { PlanTarget, QuickAddParse, QuickAddPlan } from '../../shared/quick-add.js';
import { addDays, zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import type { SnapClass, SnapEvent, Snapshot } from './context.js';
import { occurrencesOf } from './move-one.js';
import { isStatement, readMove, type MoveReading } from './move-rule.js';
import { findNamed } from './named-item.js';
import { detectKind, doneCue } from './parse-rule.js';
import { planAdd } from './plan-add.js';
import { shortName, spanLabel } from './plan-done.js';
import { isEmpty, move, type Found } from './resolve.js';

const COMMAND_ONLY = /^(?:mov|resched|postpon|delay)/i;
const NAMES_AN_HOUR = /\b(?:my|the)\s+\d/i;
const SESSION_ONLY = /^(?:(?:next|class|classes|lecture)\s*)+$/i;
const EVERYTHING = /^(?:all|every|both)\b/i;
const PRONOUN = /\b(?:it|that|this|them|those|these)\b/i;
const AND = /\s*(?:,|&|\band\b)\s*/i;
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

function byDescription({ action, words, shape }: MoveReading, snap: Snapshot): Found | null {
  const target = action.target!;
  if (words && !(target.time && SESSION_ONLY.test(words))) return SESSION_ONLY.test(words) && shape !== 'nowhere' ? onlyClass(target, snap) : null;
  if (!target.time) throw refuse('Say what to move');
  const found = atClock(target, snap);
  if (isEmpty(found)) throw refuse('Couldn’t find anything at that time');
  return found;
}

function findEach(reading: MoveReading, snap: Snapshot): Found[] {
  const { words, action, shape } = reading;
  const mustBeSure = isStatement(reading);
  const target = shape === 'nowhere' ? {} : action.target!;
  const whole = findNamed(words, target, snap, mustBeSure);
  if (!isEmpty(whole)) return [whole];
  const parts = words.split(AND).filter(Boolean);
  if (parts.length < 2) return [];
  const names = parts.map((part, i) => (/^\d+$/.test(part) ? parts[i - 1]?.replace(/\d+$/, part) ?? part : part));
  const found = names.map((name) => findNamed(name, target, snap, mustBeSure));
  if (found.every(isEmpty)) return [];
  const missing = names.find((_name, i) => isEmpty(found[i]));
  if (missing) throw refuse(`Couldn’t find ${missing}`);
  return found;
}

const itemsOf = (f: Found) => [...f.classes, ...f.events, ...f.works];
const titlesOf = (f: Found) => itemsOf(f).map((x) => ('name' in x ? x.name : x.title));

function asDestination(reading: MoveReading, found: Found[], snap: Snapshot): MoveReading['action'] {
  const { action, verb } = reading;
  const { from, to, time, halfUnsaid } = { halfUnsaid: false, ...action.target! };
  if (!COMMAND_ONLY.test(verb) || !time || found.length !== 1) return action;
  const [item] = [...found[0].classes, ...found[0].events];
  if (!item) return action;
  const isOnDay = !from || occurrencesOf(item, from, to ?? from, snap).length > 0;
  const { said, target } = action;
  return isOnDay
    ? { op: 'move', said, target: { ...target!, time: null }, toTime: time, halfUnsaid }
    : { op: 'move', said, target: { ...target!, from: null, to: null, time: null }, toDate: from, toTime: time, halfUnsaid };
}

function planMoves(action: MoveReading['action'], found: Found[], snap: Snapshot, said: string): QuickAddPlan[] {
  return found.flatMap((f) => move(action, { ...action.target!, type: f.classes.length ? 'class' : f.events.length ? 'event' : 'coursework', ids: itemsOf(f).map((x) => x.id) }, snap, said));
}

export function moveSaid(said: string, snap: Snapshot, rulesOnly = false): QuickAddPlan[] | null {
  const reading = readMove(said, snap.now, snap.tz, snap.allClasses);
  if (!reading) return null;
  const { action, words, verb, shape, lands } = reading;
  const isBare = !words && (shape === 'nowhere' || (!COMMAND_ONLY.test(verb) && !NAMES_AN_HOUR.test(said) && !PRONOUN.test(said)));
  if (isBare || /^\d+$/.test(words)) return null;
  if (EVERYTHING.test(words) && shape === 'moved') throw refuse('Quick add moves one thing at a time');
  const described = byDescription(reading, snap);
  if (described) return planMoves(action, [described], snap, said);

  const found = findEach(reading, snap);
  if (!found.length) {
    if (shape !== 'moved') return null;
    if (!isStatement(reading) || !lands) throw refuse(`Couldn’t find ${words}`);
    if (doneCue(words) === 'strong') throw refuse('Say those one at a time');
    const parsed: QuickAddParse = { intent: 'add', title: words[0].toUpperCase() + words.slice(1), kind: detectKind(words), location: null, ...lands };
    return [planAdd(words, parsed, parsed, snap, rulesOnly)];
  }
  if (shape === 'moved') return planMoves(action, found, snap, said);
  if (found.some((f) => titlesOf(f).some((title) => title.toLowerCase().includes(verb.toLowerCase())))) return null;
  return planMoves(shape === 'nowhere' ? asDestination(reading, found, snap) : action, found, snap, said);
}
