import { MAX_SPAN_DAYS, type QuickAddDonePlan, type QuickAddParse } from '../../shared/quick-add.js';
import { classOccurrences, eventOccurrences, type Occurrence, type RecurringClass, type RecurringEvent } from '../../shared/recurrence.js';
import { replacesMeeting } from '../../shared/replace-class.js';
import { addDays, dateRange, daysBetween, utcToZoned, zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { GENERIC_EVENT_WORDS, isTypo, matchTitle, NEUTRAL_WORDS, STOP_WORDS, SUBJECT_WORDS, tokens, WEAK_WORDS, wordSimilarity } from './fuzzy.js';
import { classMatchScore, rankClasses, withoutClassNumbers } from './match-class.js';
import { CANCEL, dateReadings, detectKind, doneFallback, isEmptyDoneTitle, normalizeWords, parseRule } from './parse-rule.js';
import type { DateSpan } from './span.js';

export type CurrentClass = RecurringClass & { name: string };
export type DoneCoursework = { id: string; title: string; kind: string; class_id: string; due_at: string; is_completed: boolean; duration_minutes?: number | null };
export type DoneEvent = RecurringEvent & { title: string; is_completed: boolean };
export type DoneCompletion = { class_id: string | null; event_id: string | null; occurrence_date: string; occurrence_time?: string | null };

export type DoneInput = {
  /** What the parser understood (title, kind, and its date, which is only a hint here). */
  parsed: QuickAddParse;
  /** The raw sentence, for words the parser dropped ("calss", "lecture") and the kind. */
  text: string;
  /** The rule parser's title when Gemini parsed the sentence, so either reading of the name can match. */
  altTitle?: string;
  /** Classes the sentence names, best first (Gemini's pick, then the rule matcher's). */
  classes: CurrentClass[];
  /** Every class, for "cancel class monday" when exactly one meets that day, and for naming coursework's class. */
  allClasses: CurrentClass[];
  /** The sentence fits two classes equally ("cs" for CS 2500 and CS 3500): neither is preferred. */
  classTie?: boolean;
  span?: DateSpan | null;
  /** Days the sentence could mean, likeliest first; empty when no day was named. */
  dates: string[];
  coursework: DoneCoursework[];
  events: DoneEvent[];
  completions: DoneCompletion[];
  tz: string;
  today: string;
  now: Date;
};

export type Candidate = Omit<QuickAddDonePlan, 'action' | 'summary'> & {
  done: boolean;
  score: number;
  /** Only the title's kind word was said ("midterm" for Midterm 2). */
  vague?: boolean;
  /** Every word of the title was said ("quiz 4" for Quiz 4), or it is a class's meeting. */
  full?: boolean;
  linked?: boolean;
  kind?: string;
  classId?: string;
  /** The score without the day, when the day may rank this candidate but not make it plausible. */
  dayless?: number;
  /** Every word said is in the title ("quiz 2" for Quiz 2 and for Ear training quiz 2). */
  allSaid?: boolean;
};

/** A class session word, typos allowed ("calss", "lectrue"). */
const SESSION_WORDS = ['class', 'classes', 'lecture', 'lab', 'recitation', 'seminar', 'discussion', 'section', 'lesson'];
// "lab report" is coursework, not a lab session.
const isSessionWord = (w: string) => w === 'clas' || SESSION_WORDS.some((s) => w === s || isTypo(w, s));
/** A filler or kind word, typos and shortenings included ("assignmnet", "hw"). */
const isFiller = (w: string) => NEUTRAL_WORDS.has(w) || [...NEUTRAL_WORDS].some((n) => n.length >= 5 && wordSimilarity(w, n) >= 0.75);
export const PAST = /\b(?:was|were|got|had|did|didn'?t|yesterday|ago|already|earlier)\b/i;
/** Verbs said of work, not of a class meeting. */
const WORK_VERB = /\b(?:finish\w*|submit\w*|complet\w*|(?:turn|hand)(?:ed)?\s+in|done\s+with|did)\b/i;

/**
 * Pick the one existing item a "done" sentence means, scoring every candidate:
 * - class meetings of a named class on the days said (or the nearest meeting when no day is said);
 * - coursework of any kind: title words (typos, prefixes and shortenings allowed), the named class and the kind add up;
 * - events whose title shares a real word with the sentence, on the days said (or within a week either side).
 * Said words an item doesn't account for count against it. The likeliest day scores most, then any other reading of it.
 * Done items lose a little, so an open match wins a tie, then the occurrence nearest to now.
 * Throws 422 only when nothing plausible is left.
 */
export function chooseDone(input: DoneInput): Candidate {
  const { parsed, text, dates, tz, today, now } = input;
  const classes = [...input.classes];
  const said = [...new Set([parsed.title, input.altTitle ?? ''].flatMap(tokens))];
  // The rule parser and Gemini sometimes disagree on the kind ("hw" said but kind "event"): trust either.
  const kind = parsed.kind !== 'event' ? parsed.kind : detectKind(text);
  const pastTense = PAST.test(text);
  const dateBonus = (date: string) => (!dates.length ? 0 : date === dates[0] ? 3 : dates.includes(date) ? 1.5 : 0);
  const isDone = (id: string, date: string) => input.completions.some((x) => (x.class_id ?? x.event_id) === id && x.occurrence_date === date);
  // A meeting an exam or quiz took the place of isn't on the calendar, so there's nothing to cancel.
  const takenBy = (cls: RecurringClass, o: Occurrence) => takenByWork(input, cls, o);
  const meetingsOn = (cls: RecurringClass, date: string) => openMeetings(input, cls, date);
  const meetingDone = (id: string, date: string, time: string) =>
    input.completions.some((x) => x.class_id === id && x.occurrence_date === date && !!x.occurrence_time && x.occurrence_time.slice(0, 5) === time);
  // Words that name the class ("statics", "diff eq", "3500") aren't expected in a coursework or event title.
  const classWords = classes.flatMap((c) => tokens(c.name));
  const namesClass = (w: string) => classWords.some((c) => wordSimilarity(w, c) > 0);
  // A subject said that names none of the user's classes ("bio" with no biology class) must be in the item's own title.
  const otherSubjects = said.filter((w) => SUBJECT_WORDS.has(w) && !namesClass(w) && !input.allClasses.some((c) => classMatchScore(w, c.name) > 0));
  const fitsSubjects = (title: string) => otherSubjects.every((w) => tokens(title).some((t) => wordSimilarity(w, t) > 0));
  const unexplained = (extra: string[]) =>
    1.5 * extra.filter((w) => w.length >= 3 && !isFiller(w) && !classWords.some((c) => wordSimilarity(w, c) > 0)).length;
  const found: Candidate[] = [];
  // Words that name the item itself: not the class, its kind, filler, a session word or a number.
  const distinct = said.filter(
    (w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP_WORDS.has(w) && !isFiller(w) && !isSessionWord(w) && !namesClass(w),
  );

  const classIds = classes.map((c) => c.id);
  // A kind said outright ("midterm", "quiz", "hw") rules out work of another kind.
  const saidKind = detectKind(text);
  // "cancel bio monday" is shaped like a class cancel: work is meant only with a kind, an item word, a number or a work
  // verb ("finished"), or when it's due on the day said.
  const workCue = saidKind !== 'event' || distinct.length > 0 || said.some((w) => /^\d+$/.test(w)) || WORK_VERB.test(normalizeWords(text));
  const courseworkFound: (Candidate & { titleWords: string[]; sure: boolean })[] = [];
  for (const c of input.coursework) {
    if (!fitsSubjects(c.title) || (saidKind !== 'event' && c.kind !== saidKind)) continue;
    const linked = classIds.includes(c.class_id);
    // Words that named the class don't also count as title words of its work: "cancel circuits friday" is the
    // Circuits class, not "Circuits HW 6".
    const m = linked
      ? matchTitle(said.filter((w) => !namesClass(w)), tokens(c.title).filter((t) => !said.some((w) => namesClass(w) && wordSimilarity(w, t) > 0)).join(' '))
      : matchTitle(said, c.title);
    const sameKind = kind !== 'event' && c.kind === kind;
    const date = utcToZoned(new Date(c.due_at), tz).date;
    const onDay = dates.length > 0 && dates.includes(date);
    // "problem set 12" is never Problem Set 6, and "chem essay" is never Lab Notebook 5.
    if (m.numberClash || (distinct.length && !m.strong) || (!workCue && dates.length && !onDay)) continue;
    // Only the kind word of the title was said ("midterm" for Midterm 2): fine when it is the only such item.
    const vague = !m.strong && !m.covered && m.weakMatched > 0 && sameKind;
    // A title that is only a kind word, said in full ("finished the midterm" for Midterm).
    const wholeKind = m.covered && !m.strong && m.weakMatched > 0;
    // Plausible with a real title word, the whole title ("homework 9"), the named class plus its kind or a title word,
    // the kind due that day, or the kind word of the title.
    if (!(m.strong > 0 || (m.covered && m.score >= 1) || (linked && (sameKind || m.score > 0)) || (sameKind && onDay) || vague || wholeKind)) continue;
    // The day only ranks: Gemini sometimes fills in today for "finished my statics homework".
    const score =
      2 * m.score + (m.covered ? 1 : 0) + (linked ? 3 : 0) + (sameKind ? (linked ? 2 : 1) : 0) + dateBonus(date)
      + (vague ? 1 : 0) - unexplained(m.extra)
      // Every word naming the item is in its title, typos included ("webwrok" for Webwork 12).
      + (m.strong && distinct.length && distinct.every((w) => !m.extra.includes(w)) ? 1 : 0)
      // "finished my chem paper" is about Chem's work, not another class's essay.
      - (classIds.length && !linked ? 4 : 0);
    courseworkFound.push({
      type: 'coursework', id: c.id, title: c.title, date, startsAt: new Date(c.due_at).toISOString(), perOccurrence: false, done: c.is_completed,
      score, vague, full: m.covered, linked, kind: c.kind, classId: c.class_id, titleWords: tokens(c.title), sure: m.strong > 0 || m.covered,
      allSaid: m.unused.length === 0 && m.matched.length > 0,
    });
  }
  // "lab" in "chem lab notebook", "fundies lab 11" or "pre lab" (Prelab 4) is part of the coursework's name, not a lab session.
  const textWords = tokens(text);
  const inTitle = (w: string, titleWords: string[]) =>
    titleWords.includes(w) ||
    textWords.some((x, i) => x === w && titleWords.some((t) => t === `${textWords[i - 1]}${w}` || t === `${w}${textWords[i + 1]}`));
  const sessionSaid = [...new Set([...said, ...textWords])].filter(isSessionWord);
  const session = sessionSaid.length > 0 && !sessionSaid.every((w) => courseworkFound.some((c) => c.sure && inTitle(w, c.titleWords)));
  for (const c of courseworkFound) found.push({ ...c, score: c.score - (session && !c.sure ? 2 : 0) });

  // "cancel class monday" names no class: fine when only one class meets that day.
  const vague = said.every((w) => STOP_WORDS.has(w) || WEAK_WORDS.has(w) || isSessionWord(w));
  let several = 0;
  if (!classes.length && session && vague && dates.length && kind === 'event') {
    const meeting = input.allClasses.filter((c) => c.end_date >= dates[0] && meetingsOn(c, dates[0]).length);
    if (meeting.length === 1) classes.push(meeting[0]);
    several = meeting.length;
  }

  classes.forEach((cls, rank) => {
    if (!fitsSubjects(cls.name)) return;
    let score = 3 + (rank === 0 && !input.classTie ? 1 : 0) + (session ? 4 : 0) - unexplained(distinct);
    // "finished statics homework" is about the homework, not today's Statics class.
    if (kind !== 'event' && !session) score -= 3;
    // A day said ("canceled Monday") means every meeting of the class that day; no day, just the meeting picked.
    const add = (o: Occurrence, bonus: number, wholeDay: boolean) => {
      const times = wholeDay ? meetingsOn(cls, o.date).map((m) => m.time!) : [o.time!];
      found.push({
        type: 'class', id: cls.id, title: cls.name, date: o.date, startsAt: o.startsAt.toISOString(), perOccurrence: true, times,
        done: times.every((t) => meetingDone(cls.id, o.date, t)), score: score + bonus, full: true,
      });
    };
    if (dates.length) {
      // The likeliest day's meetings are all exams or quizzes: say so (below) rather than pick the same day another week.
      const taken = !input.span && classOccurrences(cls, dates[0], dates[0], tz).length > 0 && !meetingsOn(cls, dates[0]).length;
      for (const date of taken ? [] : dates) {
        const o = meetingsOn(cls, date)[0];
        if (o) add(o, dateBonus(date), true);
      }
    } else {
      // No day said: the next meeting that hasn't ended ("cancel my diff eq class"), or in the past tense the last one that started.
      const all = classOccurrences(cls, addDays(today, -7), addDays(today, 7), tz).filter((x) => !takenBy(cls, x));
      const o = pastTense ? all.filter((x) => x.startsAt <= now).at(-1) : all.find((x) => x.endsAt > now);
      if (o) add(o, 0, false);
    }
  });

  // Events sharing a real title word ("Physics club canceled" prefers the club to the Physics class).
  // No day said: a week back, and far enough ahead for a one-off ("cancel dad's birthday dinner" on the 29th).
  const from = dates.length ? null : addDays(today, -7);
  const to = dates.length ? null : addDays(today, LOOK_AHEAD_DAYS);
  // Events named well but not on the day said ("skip running club friday"): say so, don't add an event instead.
  const notThatDay: string[] = [];
  for (const e of input.events) {
    const m = matchTitle(said, e.title);
    if (!m.strong || m.numberClash || !fitsSubjects(e.title)) continue;
    // A name word said in place of one of the title's ("mom's birthday dinner" vs Dad's birthday dinner): another event.
    const titleLeft = tokens(e.title).filter((t) => t.length >= 3 && !STOP_WORDS.has(t) && !WEAK_WORDS.has(t) && !/^\d+$/.test(t) && !m.matched.some((x) => x.includes(t)));
    const saidLeft = m.extra.filter((w) => w.length >= 3 && !isFiller(w) && !namesClass(w) && !isSessionWord(w));
    if (titleLeft.length && saidLeft.length) continue;
    const weekly = e.repeat === 'weekly';
    let occurrences = from && to ? eventOccurrences(e, from, to, tz) : dates.flatMap((d) => eventOccurrences(e, d, d, tz).filter((o) => o.date === d || !weekly));
    // No day said for a weekly event: like a class, the next one that hasn't ended, or in the past tense the last one.
    if (weekly && !dates.length) {
      const o = pastTense ? occurrences.filter((x) => x.startsAt <= now).at(-1) : occurrences.find((x) => x.endsAt > now);
      occurrences = o ? [o] : [];
    }
    // Only a word many events share matched ("club" of "Club soccer"): the day ranks it but alone doesn't make it a match.
    const generic = m.matched.every((w) => GENERIC_EVENT_WORDS.has(w) || WEAK_WORDS.has(w) || /^\d+$/.test(w));
    const named = 2 * m.score + (m.covered ? 1 : 0) - unexplained(m.extra) - (kind !== 'event' ? 1 : 0) >= 2;
    if (!occurrences.length && dates.length && named && !generic) notThatDay.push(e.title);
    for (const o of occurrences) {
      const dayless = 2 * m.score + (m.covered ? 1 : 0) - unexplained(m.extra) - (kind !== 'event' ? 1 : 0);
      found.push({
        type: 'event', id: e.id, title: e.title, date: o.date, startsAt: o.startsAt.toISOString(), perOccurrence: weekly,
        done: weekly ? isDone(e.id, o.date) : e.is_completed, score: dayless + dateBonus(o.date), full: m.covered, ...(generic ? { dayless } : {}),
      });
    }
  }

  const distance = (c: Candidate) => Math.abs(Date.parse(c.startsAt) - now.getTime());
  const rank = (c: Candidate) => c.score - (c.done ? 1 : 0);
  const plausible = found.filter((c) => (c.dayless ?? c.score) >= 2);
  plausible.sort((a, b) => rank(b) - rank(a) || distance(a) - distance(b));
  const pick = plausible[0];
  const className = (id?: string) => shortName(input.allClasses.find((c) => c.id === id)?.name ?? '');
  const label = (c: Candidate) => (c.type === 'class' ? shortName(c.title) : c.classId && className(c.classId) ? `${c.title} (${className(c.classId)})` : c.title);
  // Two different items fit equally well and fully ("quiz 4" in two classes, "cs" for two CS classes): ask, don't guess.
  const rival = plausible.find((c) => c.id !== pick?.id && !c.done && Math.abs(rank(c) - rank(pick!)) < 0.01 && c.type === pick!.type);
  if (pick && !pick.done && rival && pick.full && rival.full) {
    throw new HttpError(422, `${label(pick)} or ${label(rival)}? Say which one, so nothing was marked done.`, 'ambiguous');
  }
  // Nothing but shared words was said ("quiz 2" for Quiz 2 and Ear training quiz 2, no class named): ask.
  const alike = pick?.type === 'coursework' && pick.allSaid && !pick.done && !classes.length && !distinct.length
    ? plausible.find((c) => c.type === 'coursework' && c.id !== pick.id && !c.done && c.allSaid)
    : undefined;
  if (pick && alike) throw new HttpError(422, `${label(pick)} or ${label(alike)}? Say which one, so nothing was marked done.`, 'ambiguous');
  // Only the kind word was said and other such items fit too (within the class named, if one was).
  if (pick?.vague && plausible.some((c) => c.vague && c.id !== pick.id && !c.done && c.linked === pick.linked)) {
    throw new HttpError(422, `More than one ${KIND_NAMES[pick.kind ?? ''] ?? 'item'} matches “${parsed.title}”, so nothing was marked done. Say which one.`);
  }
  if (pick) return pick;
  if (several > 1) {
    throw new HttpError(422, `${several} classes meet on ${dayLabel(dates[0])}, so nothing was marked done. Say which one.`);
  }

  // The class was clearly meant but doesn't meet on the day said: say so rather than "couldn't find".
  const cls = classes[0];
  const exam = cls && dates.length && !input.span && (session || kind === 'event') ? classOccurrences(cls, dates[0], dates[0], tz).map((o) => takenBy(cls, o)).find(Boolean) : undefined;
  if (exam) throw new HttpError(422, `${shortName(cls.name)} has ${exam.title} in place of class on ${dayLabel(dates[0])}, so nothing was marked done.`);
  if (cls && dates.length && (session || kind === 'event')) {
    throw new HttpError(422, `${shortName(cls.name)} doesn’t meet ${input.span ? spanLabel(input.span) : `on ${dayLabel(dates[0])}`}, so nothing was marked done.`);
  }
  if (notThatDay.length) throw new HttpError(422, `${notThatDay[0]} isn’t on ${input.span ? spanLabel(input.span) : dayLabel(dates[0])}, so nothing was marked done.`);
  if (isEmptyDoneTitle(parsed.title)) throw new HttpError(422, 'Say what to mark done, e.g. “cancel diff eq Monday”.');
  throw new HttpError(422, `Couldn’t find ${parsed.title} to mark done.`, 'not_found');
}

/**
 * Everything but the stored items for `chooseDone`, whichever parser read the sentence (`rule` is the rule parser's
 * reading; the same object when it was the parser). Every reading of the day is tried ("december 7th" may be the one
 * just gone, "monday" the coming one or the last), so a Gemini slip is absorbed. Gemini's class comes first, then the
 * rule matcher's; a class that has ended still counts for a past day.
 */
export function prepareDone(
  text: string, parsed: QuickAddParse, rule: QuickAddParse, everyClass: CurrentClass[], tz: string, now: Date,
): Omit<DoneInput, 'coursework' | 'events' | 'completions'> {
  const today = utcToZoned(now, tz).date;
  const span = parsed.date && parsed.until && parsed.until >= parsed.date ? { from: parsed.date, to: parsed.until } : null;
  const current = rankClasses(text, everyClass.filter((c) => c.end_date >= today));
  const ranked = current.length ? current : rankClasses(text, everyClass);
  // Equal best scores ("cs" for CS 2500 and CS 3500) keep both, unpreferred.
  const best = ranked.filter((x) => x.score === ranked[0]?.score).map((x) => x.cls);
  // A number in the class's name ("calc 2 jan 4", "calc 2 webwork") is neither a day nor an item number.
  const sameParse = parsed === rule;
  const plain = withoutClassNumbers(text, best.map((c) => c.name));
  if (plain !== text) {
    const reread = parseRule(plain, now, tz);
    rule = { ...rule, title: reread.title, date: reread.date };
    parsed = sameParse ? rule : { ...parsed, title: withoutClassNumbers(parsed.title, best.map((c) => c.name)) };
    text = plain;
  }
  const readings = dateReadings(text, now, tz);
  const dates = span ? dateRange(span.from, span.to) : parsed.date && !readings.includes(parsed.date) ? [parsed.date, ...readings] : readings;
  const named = [everyClass.find((c) => c.id === parsed.classId), ...best];
  const classes = named.filter((c, i): c is CurrentClass => !!c && named.findIndex((x) => x?.id === c.id) === i);
  const classTie = best.length > 1 && !parsed.classId;
  return { parsed, text, altTitle: sameParse ? undefined : rule.title, classes, classTie, allClasses: everyClass, dates, span, tz, today, now };
}

/** How far ahead an undated sentence looks for a one-off event. */
const LOOK_AHEAD_DAYS = 60;
const KIND_NAMES: Record<string, string> = { assignment: 'assignment', quiz: 'quiz', exam: 'exam', project: 'project' };
/** "Mon, Dec 21" */
const dayLabel = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

/** "CS 3500 Object-Oriented Design" → "CS 3500" (non-breaking space so a phone toast never splits it). */
export function shortName(name: string): string {
  return name.match(/^[A-Za-z]{2,5}\s*\d{4}/)?.[0].replace(/\s+/, ' ') ?? name;
}

export function doneWindow({ dates, today, tz }: Pick<DoneInput, 'dates' | 'today' | 'tz'>) {
  const sorted = [...dates].sort();
  const from = sorted[0] ?? addDays(today, -7);
  const to = sorted.at(-1) ?? addDays(today, LOOK_AHEAD_DAYS);
  return {
    from,
    to,
    workFrom: zonedToUtc(addDays(today, -180), '00:00', tz).toISOString(),
    workBefore: zonedToUtc(addDays(today, 365), '00:00', tz).toISOString(),
    eventsFrom: zonedToUtc(addDays(from, -3), '00:00', tz).toISOString(),
    eventsBefore: zonedToUtc(addDays(to, 1), '00:00', tz).toISOString(),
  };
}

const takenByWork = (input: DoneInput, cls: RecurringClass, o: Occurrence) =>
  input.coursework.find((cw) => replacesMeeting({ ...cw, duration_minutes: cw.duration_minutes ?? null }, cls.id, o));
const openMeetings = (input: DoneInput, cls: RecurringClass, date: string) =>
  classOccurrences(cls, date, date, input.tz).filter((o) => !takenByWork(input, cls, o));

export const shortDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' });

export function spanLabel({ from, to }: DateSpan): string {
  if (from === to) return `on ${dayLabel(from)}`;
  const end = from.slice(0, 7) === to.slice(0, 7) ? String(Number(to.slice(8))) : shortDay(to);
  return `${shortDay(from)}–${end}`;
}

const VAGUE_WORDS = new Set(['all', 'every', 'whole', 'entire', 'any', 'today', 'tomorrow', 'week']);
const NEGATED = /\b(?:don['’]?t|do not|never|not)\s+(?:cancel|cancle|skip|mark)\b/i;
const DO_NOT_DELETE = /\b(?:don['’]?t|do not|never|not)(?!\s+forget\b)(?:[\s,]+[\p{L}'’]+){0,3}[\s,]+(?:delete|remove)\b/iu;
export const saysNotTo = (text: string) => [NEGATED, DO_NOT_DELETE].some((re) => re.test(normalizeWords(text)));
const NOT_YET = /\b(?:not|never|almost|nearly|half|no longer|ain['’]?t|won['’]?t|(?:is|are|was|were|has|have|had|did)n['’]?t)(?:\s+(?:going to|gonna|getting|be|yet|even|really|actually|quite|all|been|being|fully))*\s+/;
const DONE_STATE = /\b(?:done|finished|completed?|submitted|turned in|handed in|called off|check(?:ed)? off|cross(?:ed)? off|skip(?:ped|ping)?)\b/;
const SAYS_NOT_DONE = new RegExp(`(?:${NOT_YET.source}|\\bun[\\s-])(?:${CANCEL.source}|${DONE_STATE.source})`, 'i');
const saysNotDone = (text: string) => SAYS_NOT_DONE.test(normalizeWords(text));
const EXCEPT = /\b(?:except|but not|other than|besides|apart from|aside from|excluding|minus)\b/i;
const sayWhichDays = () => new HttpError(422, 'Say which days, e.g. “cancel all my classes this week”, so nothing was marked done.');

export function chooseMany(input: DoneInput): Candidate[] {
  if (input.parsed.deletes || !saysNotDone(input.text)) return pickMany(input);
  try {
    pickMany(input);
  } catch (e) {
    const isNewEvent = e instanceof HttpError && e.code === 'not_found' && doneFallback(input.text, input.now, input.tz);
    if (!(e instanceof HttpError) || isNewEvent) throw e;
  }
  throw new HttpError(422, 'That says it isn’t done or canceled, so nothing was marked done.');
}

function pickMany(input: DoneInput): Candidate[] {
  const { parsed } = input;
  const said = [parsed.title, input.altTitle ?? ''].flatMap(tokens);
  const vague = said.every((w) => STOP_WORDS.has(w) || WEAK_WORDS.has(w) || VAGUE_WORDS.has(w) || isSessionWord(w));
  if (saysNotTo(input.text)) throw new HttpError(422, 'That says not to, so nothing was marked done.');
  if (EXCEPT.test(input.text)) throw new HttpError(422, 'Quick add can’t leave some out yet. Say which ones to mark done, so nothing was marked done.');
  const span = input.span ?? (parsed.every && input.dates.length ? { from: input.dates[0], to: input.dates[0] } : null);
  if (daysBetween(span?.from ?? input.today, span?.to ?? input.today) >= MAX_SPAN_DAYS) {
    throw new HttpError(422, `That’s more than ${MAX_SPAN_DAYS} days at once, so nothing was marked done. Say a shorter stretch.`);
  }
  if (parsed.every && !input.classes.length && vague) {
    if (!span) throw sayWhichDays();
    return everyClass({ ...input, span }, span);
  }
  if (!span) {
    const pick = chooseDone(input);
    if (parsed.every && pick.type === 'class') throw sayWhichDays();
    return [pick];
  }
  return spread({ ...input, span }, chooseDone({ ...input, span }), span);
}

export function namesOnly(said: string, title: string, className = ''): boolean {
  const words = [...new Set(tokens(said))];
  const names = (w: string | undefined, next: string | undefined) => !!w && !!next && classMatchScore(`${w} ${next}`, className) > 0;
  return matchTitle(words, title).extra.every((w) => {
    const i = words.indexOf(w);
    return NEUTRAL_WORDS.has(w) || classMatchScore(w, className) > 0 || names(words[i - 1], w) || names(w, words[i + 1]);
  });
}

function stillAhead(input: DoneInput, span: DateSpan, o: Occurrence): boolean {
  return PAST.test(input.text) || span.to < input.today || o.endsAt > input.now;
}

function classMeetings(input: DoneInput, cls: CurrentClass, span: DateSpan): { held: number; open: Candidate[] } {
  const isDone = (date: string, time: string) =>
    input.completions.some((x) => x.class_id === cls.id && x.occurrence_date === date && !!x.occurrence_time && x.occurrence_time.slice(0, 5) === time);
  let held = 0;
  const open: Candidate[] = [];
  for (const date of dateRange(span.from, span.to)) {
    const meetings = openMeetings(input, cls, date).filter((o) => stillAhead(input, span, o));
    held += meetings.length;
    const left = meetings.filter((o) => !isDone(date, o.time!));
    if (left.length) {
      open.push({ type: 'class', id: cls.id, title: cls.name, date, startsAt: left[0].startsAt.toISOString(), perOccurrence: true, times: left.map((o) => o.time!), done: false, score: 0, full: true });
    }
  }
  return { held, open };
}

function spread(input: DoneInput, pick: Candidate, span: DateSpan): Candidate[] {
  const when = spanLabel(span);
  if (pick.type === 'class') {
    const cls = [...input.classes, ...input.allClasses].find((c) => c.id === pick.id);
    if (!cls) return [pick];
    const { held, open } = classMeetings(input, cls, span);
    if (!held) throw new HttpError(422, `${shortName(cls.name)} has no classes left ${when}, so nothing was marked done.`);
    if (!open.length) throw new HttpError(409, `${shortName(cls.name)} is already done ${when}.`, 'already_done', shortName(cls.name));
    return open;
  }
  const event = pick.type === 'event' ? input.events.find((e) => e.id === pick.id) : undefined;
  if (!event || event.repeat !== 'weekly') return [pick];
  const held = eventOccurrences(event, span.from, span.to, input.tz).filter((o) => o.date >= span.from && o.date <= span.to && stillAhead(input, span, o));
  const open = held.filter((o) => !input.completions.some((x) => x.event_id === event.id && x.occurrence_date === o.date));
  if (!held.length) throw new HttpError(422, `${event.title} has nothing left ${when}, so nothing was marked done.`);
  if (!open.length) throw new HttpError(409, `${event.title} is already done ${when}.`, 'already_done', event.title);
  return open.map((o) => ({ type: 'event', id: event.id, title: event.title, date: o.date, startsAt: o.startsAt.toISOString(), perOccurrence: true, done: false, score: 0 }));
}

function everyClass(input: DoneInput, span: DateSpan): Candidate[] {
  const when = spanLabel(span);
  const meeting = input.allClasses.filter((c) => c.start_date <= span.to && c.end_date >= span.from).map((c) => classMeetings(input, c, span));
  const open = meeting.flatMap((m) => m.open).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  if (!meeting.some((m) => m.held)) throw new HttpError(422, `No classes meet ${when}, so nothing was marked done.`);
  if (!open.length) throw new HttpError(409, `Your classes are already done ${when}.`, 'already_done', 'Your classes');
  return open;
}
