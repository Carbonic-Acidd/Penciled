import { GENERIC_EVENT_WORDS, matchTitle, NEUTRAL_WORDS, STOP_WORDS, tokens, WEAK_WORDS } from './fuzzy.js';
import type { Entry } from './calendar-entries.js';
import type { Snapshot } from './context.js';
import { classMatchScore, matchClass } from './match-class.js';
import { detectKind } from './parse-rule.js';

const SESSION = /^(?:class|classes|calss|lecture|lectures|lec|lab|recitation|rec|seminar|discussion|section|session|course|meeting)$/;

const TESTS = /\b(?:exams?|midterms?|finals?|tests?)$/;
export const workKind = (words: string) => (TESTS.test(words) ? 'exam' : detectKind(words));
const CALLED = /\b(final|midterm)/;
export function isCalled(words: string, title: string): boolean {
  const name = words.match(CALLED)?.[1];
  return !name || title.toLowerCase().includes(name);
}

export type Subject = { type: Entry['type']; id: string };

function outsideTheClass(words: string[], name: string): string[] {
  const whole = classMatchScore(words.join(' '), name);
  return words.filter((_, i) => classMatchScore(words.filter((_, j) => j !== i).join(' '), name) >= whole);
}

type Titled = Subject & { title: string; kind: string; classId: string | null };
type Fit = Titled & { score: number; isWhole: boolean };

function bestTitles(words: string[], items: Titled[]): Fit[] {
  const fits = items.flatMap((item): Fit[] => {
    const match = matchTitle(words, item.title);
    if (match.numberClash || match.extra.some((w) => !NEUTRAL_WORDS.has(w)) || !(match.strong || (match.weakMatched && !match.unused.length))) return [];
    if (!match.covered && match.unused.length && match.matched.every((w) => GENERIC_EVENT_WORDS.has(w) || WEAK_WORDS.has(w))) return [];
    return [{ ...item, score: match.score - match.unused.length / 10, isWhole: match.covered }];
  });
  const whole = fits.some((f) => f.isWhole) ? fits.filter((f) => f.isWhole) : fits;
  const top = Math.max(...whole.map((f) => f.score));
  return whole.filter((f) => f.score >= top - 0.01);
}

export function findSubjects(about: string, snap: Snapshot): Subject[] {
  const words = tokens(about).filter((w) => !STOP_WORDS.has(w));
  if (!words.length) return [];
  const cls = matchClass(about, snap.classes) ?? matchClass(about, snap.allClasses);
  const outside = cls ? outsideTheClass(words, cls.name) : words;
  const events = snap.events.map((e): Titled => ({ type: 'event', id: e.id, title: e.title, kind: 'event', classId: null }));
  const work = snap.coursework.map((w): Titled => ({ type: 'coursework', id: w.id, title: w.title, kind: w.kind, classId: w.class_id }));
  if (cls && outside.every((w) => SESSION.test(w))) return [{ type: 'class', id: cls.id }];

  const kind = workKind(about);
  const ofKind = work.filter((w) => (!cls || w.classId === cls.id) && (kind === 'event' || w.kind === kind) && isCalled(about, w.title));
  const named = cls ? bestTitles(outside, ofKind) : [];
  if (named.length) return named;
  if (kind !== 'event' && outside.every((w) => WEAK_WORDS.has(w) || workKind(w) !== 'event')) return ofKind;
  return bestTitles(words, [...events, ...work]).filter((t) => t.type === 'event' || isCalled(about, t.title));
}

export const isSubject = (subjects: Subject[], entry: Entry) => subjects.some((s) => s.id === entry.id);
