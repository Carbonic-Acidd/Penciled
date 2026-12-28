import type { PlanTarget } from '../../shared/quick-add.js';
import { utcToZoned } from '../../shared/time.js';
import { HttpError } from '../http.js';
import type { SnapClass, SnapEvent, SnapWork, Snapshot } from './context.js';
import { GENERIC_EVENT_WORDS, isTypo, matchTitle, STOP_WORDS, tokens, WEAK_WORDS } from './fuzzy.js';
import { classMatchScore, rankClasses } from './match-class.js';
import { detectKind } from './parse-rule.js';
import { shortName, spanLabel } from './plan-done.js';
import type { Found } from './resolve.js';

const DAY_MS = 86_400_000;
const STILL_FRESH_DAYS = 7;
const SESSION = ['class', 'lecture'];
const HOW_OFTEN = new Set(['daily', 'weekly', 'biweekly', 'monthly']);
const EVENT_FILLER = new Set(['appointment', 'appointments', 'appt', 'event', 'thing', 'session', 'practice', 'class', 'lesson']);
const MEETING = 'meeting';
const KIND_OF: Record<string, string> = {
  homework: 'assignment', hw: 'assignment', assignment: 'assignment', exam: 'exam', test: 'exam', quiz: 'quiz', project: 'project',
};

const isSession = (word: string) => SESSION.some((s) => word === s || isTypo(word, s));
const isPartOfClass = (word: string) => ['lab', 'recitation', 'seminar', 'discussion', 'section', 'lesson'].includes(word);
const isNumber = (word: string) => /^\d+$/.test(word);
const meaningful = (words: string) => tokens(words).filter((w) => !STOP_WORDS.has(w) && w !== 's');

function unexplainedBy(className: string | undefined, said: string[], left: string[]): string[] {
  if (!className) return left;
  const scoreOf = (text: string) => classMatchScore(text, className);
  const names = (a?: string, b?: string) => !!a && !!b && scoreOf(`${a} ${b}`) > Math.max(isNumber(a) ? 0 : scoreOf(a), isNumber(b) ? 0 : scoreOf(b));
  return left.filter((w) => {
    const i = said.indexOf(w);
    const alone = !isNumber(w) && scoreOf(w) > 0;
    return !alone && !names(said[i - 1], w) && !names(w, said[i + 1]);
  });
}

export function namesClass(words: string, name: string): boolean {
  const said = meaningful(words);
  return classMatchScore(words, name) > 0 && !unexplainedBy(name, said, said.filter((w) => !isSession(w) && !(isPartOfClass(w) && tokens(name).includes(w)))).length;
}

function namesEvent(words: string, title: string, mustBeSure = false): number {
  const said = meaningful(words);
  const { score, matched, covered, unused, numberClash } = matchTitle(said, title);
  if (numberClash || !matched.some((w) => !isNumber(w))) return 0;
  const isSure = covered || matched.some((w) => !isNumber(w) && !GENERIC_EVENT_WORDS.has(w) && !HOW_OFTEN.has(w) && !WEAK_WORDS.has(w));
  const left = unused.filter((w) => !isSure || !(EVENT_FILLER.has(w) || w === MEETING));
  return left.length || (mustBeSure && !isSure) ? 0 : score + (covered ? 10 : 0);
}

function namesWork(words: string, work: SnapWork, className: string | undefined): number {
  const said = meaningful(words);
  const { score, strong, matched, covered, unused, numberClash } = matchTitle(said, work.title);
  const isKind = (w: string) => KIND_OF[w] === work.kind;
  const left = unexplainedBy(className, said, unused);
  const usesClass = left.length < unused.length;
  const named = matched.some((w) => !isNumber(w)) || (usesClass && said.some(isKind));
  if (numberClash || !named || left.some((w) => !isKind(w))) return 0;
  return (strong ? score + (covered ? 10 : 0) : 1) + (usesClass ? 5 : 0);
}

const best = <T>(items: T[], score: (item: T) => number): T[] => {
  const scored = items.map((item) => ({ item, score: score(item) })).filter((x) => x.score > 0);
  const top = Math.max(...scored.map((x) => x.score));
  return scored.filter((x) => x.score > top - 0.01).map((x) => x.item);
};

function onDay<T>(items: T[], at: (item: T) => Date, done: (item: T) => boolean, { from, to }: Pick<PlanTarget, 'from' | 'to'>, snap: Snapshot): T[] {
  const isOn = (item: T) => {
    const { date } = utcToZoned(at(item), snap.tz);
    return !!from && date >= from && date <= (to ?? from);
  };
  const since = snap.now.getTime() - STILL_FRESH_DAYS * DAY_MS;
  const near = from && items.some(isOn) ? items.filter(isOn) : items.filter((item) => at(item).getTime() >= since);
  const open = near.some((item) => !done(item)) ? near.filter((item) => !done(item)) : near;
  const ahead = open.filter((item) => at(item) >= snap.now);
  return ahead.length ? ahead : open.slice(-1);
}

function oneOf<T>(items: T[], label: (item: T) => string): T[] {
  const names = [...new Set(items.map(label))];
  if (names.length > 1) throw new HttpError(422, `${names.slice(0, 2).join(' or ')}? Say which one, so nothing was changed.`, 'ambiguous');
  return items.slice(0, 1);
}

export function findNamed(words: string, target: Pick<PlanTarget, 'from' | 'to'>, snap: Snapshot, mustBeSure = false): Found {
  const none: Found = { classes: [], events: [], works: [] };
  const nameOf = (work: SnapWork) => snap.allClasses.find((c) => c.id === work.class_id)?.name;
  const isWork = detectKind(words) !== 'event';
  const current = snap.classes.some((c) => namesClass(words, c.name)) ? snap.classes : snap.allClasses;
  const ranked = rankClasses(words, current.filter((c) => namesClass(words, c.name)));
  const classes: SnapClass[] = ranked.filter((x) => x.score === ranked[0].score).map((x) => x.cls);

  const eventScore = (e: SnapEvent) => namesEvent(words, e.title, mustBeSure);
  const weekly = best(snap.events.filter((e) => e.repeat === 'weekly' && (!e.repeat_until || e.repeat_until >= (target.from ?? snap.today))), eventScore);
  const isCopy = (event: SnapEvent) => [...classes.map((c) => c.name), ...weekly.map((e) => e.title)].includes(event.title);
  const once = onDay(snap.events.filter((e) => e.repeat !== 'weekly' && eventScore(e) > 0 && !isCopy(e)), (e) => new Date(e.starts_at), (e) => e.is_completed, target, snap);
  const events = best([...weekly, ...once], eventScore);
  const works = best(onDay(snap.coursework.filter((w) => namesWork(words, w, nameOf(w)) > 0), (w) => new Date(w.due_at), (w) => w.is_completed, target, snap), (w) => namesWork(words, w, nameOf(w)));

  const workLabel = (w: SnapWork) => `${w.title}${nameOf(w) ? ` (${shortName(nameOf(w)!)})` : ''}`;
  const pickWork = (): Found => ({ ...none, works: oneOf(works, workLabel) });
  if (isWork && works.length) return checkDay(pickWork(), target, snap);
  if (classes.length && !events.some((e) => tokens(e.title).length === meaningful(words).length)) return { ...none, classes: oneOf(classes, (c) => shortName(c.name)) };
  if (events.length) return checkDay({ ...none, events: oneOf(events, (e) => e.title) }, target, snap);
  return works.length ? checkDay(pickWork(), target, snap) : none;
}

function checkDay(found: Found, { from, to }: Pick<PlanTarget, 'from' | 'to'>, snap: Snapshot): Found {
  if (!from) return found;
  const span = { from, to: to ?? from };
  const items = [
    ...found.events.flatMap((e) => (e.repeat === 'weekly' ? [] : [{ title: e.title, at: e.starts_at, verb: 'isn’t' }])),
    ...found.works.map((w) => ({ title: w.title, at: w.due_at, verb: 'isn’t due' })),
  ];
  for (const { title, at, verb } of items) {
    const { date } = utcToZoned(new Date(at), snap.tz);
    if (date < span.from || date > span.to) throw new HttpError(422, `${title} ${verb} ${spanLabel(span)}, so nothing was changed.`);
  }
  return found;
}
