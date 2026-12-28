import { SHOWN_DETAILS, type QuickAddAddPlan, type QuickAddPlan } from '../../shared/quick-add.js';
import { daysBetween, weekdayOf, wholeDays } from '../../shared/time.js';
import { DAYS } from './context.js';
import { daysLabel as stretchLabel, summarize } from './plan-add.js';
import { shortDay, shortName, spanLabel } from './plan-done.js';

const LINE = 60;
const VERBS = ['done', 'delete', 'add', 'move', 'update', 'undone'] as const;
type Verb = (typeof VERBS)[number];
type Toggled = Extract<QuickAddPlan, { action: 'done' | 'undone' }>;

export const clip = (text: string, room = LINE) => (text.length > room ? `${text.slice(0, room - 1).trimEnd()}…` : text);
const meetings = (plan: QuickAddPlan) => (plan.action === 'done' || plan.action === 'undone' ? plan.times?.length || 1 : 1);
const label = (plan: QuickAddPlan) => (plan.type === 'class' ? shortName(plan.title) : plan.title);
const toggles = (plan: QuickAddPlan): plan is Toggled => plan.action === 'done' || plan.action === 'undone';

const nameOf = (plan: QuickAddPlan) => {
  if (plan.type !== 'coursework') return plan.type === 'class' ? 'class' : 'event';
  return plan.action === 'add' ? plan.kind : 'item';
};

function counted(plans: QuickAddPlan[]): string {
  const count = plans.reduce((sum, p) => sum + meetings(p), 0);
  const names = new Set(plans.map(nameOf));
  const noun = names.size === 1 ? [...names][0] : 'item';
  if (count === 1) return `1 ${noun}`;
  return `${count} ${noun === 'class' ? 'classes' : noun === 'quiz' ? 'quizzes' : `${noun}s`}`;
}

function headlineOf(plans: QuickAddPlan[]): string {
  const groups = VERBS.map((verb) => [verb, plans.filter((p) => p.action === verb)] as const).filter(([, group]) => group.length);
  const terse = groups.length > 2;
  const phrase = (verb: Verb, group: QuickAddPlan[]) => {
    const what = terse ? String(group.reduce((sum, p) => sum + meetings(p), 0)) : counted(group);
    switch (verb) {
      case 'done': return `marked ${what} done`;
      case 'delete': return `deleted ${what}`;
      case 'add': return `added ${what}`;
      case 'move': return `moved ${what}`;
      case 'update': return `updated ${what}`;
      case 'undone': return terse || groups.length > 1 ? `back on ${what}` : `put ${what} back on`;
    }
  };
  const text = groups.map(([verb, group]) => phrase(verb, group)).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function named(prefix: string, names: string[]): string {
  for (let shown = names.length; shown > 0; shown--) {
    const rest = names.length - shown;
    const line = `${prefix}${names.slice(0, shown).join(', ')}${rest ? ` +${rest} more` : ''}`;
    if (line.length <= LINE) return line;
  }
  const rest = names.length - 1;
  const tail = rest ? ` +${rest} more` : '';
  return `${prefix}${clip(names[0], LINE - prefix.length - tail.length)}${tail}`;
}

function detailLines(plans: QuickAddPlan[], today: string, tz: string): string[] {
  const subjects = new Map<string, QuickAddPlan[]>();
  plans.forEach((plan, i) => {
    let key = `${i}`;
    if (plan.action === 'done' || plan.action === 'undone') key = plan.perOccurrence ? `${plan.action}:${plan.type}:${plan.id}` : plan.action;
    subjects.set(key, [...(subjects.get(key) ?? []), plan]);
  });
  const dayList = (dates: string[]) => {
    if (dates.every((d) => d >= today && daysBetween(today, d) <= 6)) return dates.map((d) => summarize({ title: '', date: d }, today, tz) || 'today').join(', ');
    return dates.map((d, i) => (i > 0 && dates[i - 1].slice(0, 7) === d.slice(0, 7) ? String(Number(d.slice(8))) : shortDay(d))).join(', ');
  };
  return [...subjects.values()].map((group) => {
    const [first] = group;
    if (first.action === 'add') return clip(`Added ${first.summary}`);
    if (first.action === 'move' || first.action === 'update' || first.action === 'delete') return clip(first.summary);
    const toggled = group.filter(toggles);
    const back = first.action === 'undone' ? 'Back on: ' : '';
    if (!toggled[0].perOccurrence) return named(back || 'Done: ', toggled.map((p) => p.title));
    const dates = [...new Set(toggled.map((p) => p.date))].sort();
    const count = group.reduce((sum, p) => sum + meetings(p), 0);
    const when = dates.length <= SHOWN_DETAILS
      ? dayList(dates)
      : `${count} ${first.type === 'class' ? 'classes' : 'times'} ${spanLabel({ from: dates[0], to: dates[dates.length - 1] })}`;
    const tail = back ? ` ${when}` : `: ${when}`;
    return `${back}${clip(label(first), LINE - back.length - tail.length)}${tail}`;
  });
}

type Piece = { name: string; when: string | null };
type Subject = { prefix: string; count: number; full: Piece; short: Piece };

const ONE_LINE = 80;
const SHORT_NAME = 28;
const SHORT_EDIT = 40;
const LISTED_DAYS = 5;
const RANGE_DAYS = 4;
const UNBROKEN = 14;

const together = (text: string) => (text.length <= UNBROKEN ? text.replaceAll(' ', '\u00a0') : text);

function daysLabel(dates: string[], today: string, counted = false): string {
  const days = [...new Set(dates)].sort();
  const [from, to] = [days[0], days[days.length - 1]];
  const inARow = days.length >= RANGE_DAYS && daysBetween(from, to) === days.length - 1;
  if (from >= today && daysBetween(today, to) <= 6) {
    const names = days.map((d) => (d === today ? 'today' : DAYS[weekdayOf(d)]));
    return inARow ? `${names[0]}–${names[names.length - 1]}` : together(names.join(', '));
  }
  if (inARow) return together(spanLabel({ from, to }));
  if (days.length > LISTED_DAYS) return `${counted ? '' : `${days.length} times `}${spanLabel({ from, to })}`;
  return together(days.map((d, i) => (i > 0 && days[i - 1].slice(0, 7) === d.slice(0, 7) ? String(Number(d.slice(8))) : shortDay(d))).join(', '));
}

function allDayLabel(plans: QuickAddAddPlan[], today: string, tz: string): string | null {
  const stretches = plans.flatMap((p) => {
    const start = new Date(p.startsAt);
    return wholeDays(start, new Date(start.getTime() + (p.durationMinutes ?? 0) * 60_000), tz) ?? [];
  });
  if (stretches.length < plans.length) return null;
  const label = stretches.every((s) => s.from === s.to) ? daysLabel(stretches.map((s) => s.from), today) : stretches.map((s) => stretchLabel(s, today)).join(', ');
  return `${label}, all day`;
}

const shared = <T>(values: T[]): T | null => (values.every((v) => v === values[0]) ? values[0] : null);

function addSubject(plans: QuickAddAddPlan[], today: string, tz: string, sharedTitles: Set<string>): Subject {
  const [first] = plans;
  const { summary, repeat } = first;
  const inClass = first.class && sharedTitles.has(first.title.toLowerCase()) ? ` (${shortName(first.class.name)})` : '';
  const counted = new Set(plans.map((p) => p.date)).size < plans.length;
  const suffix = `${inClass}${counted ? ` ×${plans.length}` : ''}`;
  const due = summary.startsWith(`${first.title} due `) ? 'due ' : '';
  const when = repeat ? `every ${repeat.weekdays.map((d) => DAYS[d]).join(', ')}` : `${due}${daysLabel(plans.map((p) => p.date), today, counted)}`;
  const common = { prefix: 'Added ', count: plans.length, short: { name: `${clip(first.title, SHORT_NAME)}${suffix}`, when } };
  if (plans.length === 1) return { ...common, full: { name: `${first.title}${suffix}${summary.slice(first.title.length)}`, when: null } };
  const place = shared(plans.map((p) => p.location));
  const allDay = allDayLabel(plans, today, tz);
  if (allDay) return { ...common, full: { name: [`${first.title}${suffix}`, place && `at ${place}`, allDay].filter(Boolean).join(' '), when: null } };
  const start = new Date(first.startsAt);
  const sameTime = first.type === 'event' && shared(plans.map((p) => `${p.time} ${p.durationMinutes}`));
  const time = sameTime ? summarize({ title: '', date: today, start, end: new Date(start.getTime() + (first.durationMinutes ?? 60) * 60_000) }, today, tz) : '';
  return { ...common, full: { name: [`${first.title}${suffix}`, place && `at ${place}`, when, time].filter(Boolean).join(' '), when: null } };
}

function subjectOf(plans: QuickAddPlan[], today: string, tz: string, sharedTitles: Set<string>): Subject {
  const [first] = plans;
  if (first.action === 'add') return addSubject(plans.filter((p) => p.action === 'add'), today, tz, sharedTitles);
  if (first.action === 'move' || first.action === 'update') {
    const prefix = first.action === 'move' ? 'Moved ' : '';
    const name = first.summary.slice(prefix.length);
    return { prefix, count: 1, full: { name, when: null }, short: { name: clip(name, SHORT_EDIT), when: null } };
  }
  const when = first.action === 'delete' && first.weekly ? 'every week' : daysLabel(plans.map((p) => p.date), today);
  const prefix = first.action === 'delete' ? 'Deleted: ' : first.action === 'done' ? 'Done: ' : first.type === 'coursework' ? 'Open again: ' : 'Back on: ';
  return { prefix, count: 1, full: { name: label(first), when }, short: { name: clip(label(first), SHORT_NAME), when } };
}

function subjectKey(plan: QuickAddPlan, i: number): string {
  if (plan.action === 'done' || plan.action === 'undone') return `${plan.action}:${plan.type}:${plan.id}`;
  if (plan.action === 'add' && !plan.repeat) return `add:${plan.type}:${plan.class?.id}:${plan.title.toLowerCase()}`;
  return String(i);
}

const grouped = <T>(list: T[], key: (item: T, i: number) => string): T[][] => {
  const groups = new Map<string, T[]>();
  list.forEach((item, i) => groups.set(key(item, i), [...(groups.get(key(item, i)) ?? []), item]));
  return [...groups.values()];
};

function sentence(subjects: Subject[], size: 'full' | 'short', shown = subjects.length): string {
  return grouped(subjects, (s) => s.prefix).map((section) => {
    const more = section.slice(shown).reduce((sum, s) => sum + s.count, 0);
    const phrases = grouped(section.slice(0, shown).map((s) => s[size]), (p, i) => p.when ?? `alone ${i}`).map((pieces) => {
      const names = pieces.map((p) => p.name);
      const last = more > 0 || names.length === 1 ? '' : ` & ${names.pop()}`;
      return [`${names.join(', ')}${last}`, pieces[0].when].filter(Boolean).join(' ');
    });
    return `${section[0].prefix}${phrases.join(' · ')}${more > 0 ? ` +${more} more` : ''}`;
  }).join(' · ');
}

function oneLine(plans: QuickAddPlan[], today: string, tz: string): string {
  const groups = grouped(plans, subjectKey);
  const titles = groups.flatMap(([p]) => (p.action === 'add' && p.class ? [p.title.toLowerCase()] : []));
  const sharedTitles = new Set(titles.filter((title, i) => titles.indexOf(title) !== i));
  const subjects = groups.map((group) => subjectOf(group, today, tz, sharedTitles));
  const tries = [sentence(subjects, 'full'), sentence(subjects, 'short'), ...[5, 4, 3, 2, 1].map((shown) => sentence(subjects, 'short', shown))];
  return tries.find((line) => line.length <= ONE_LINE) ?? headlineOf(plans);
}

export function summarizeChanges(plans: QuickAddPlan[], today: string, tz: string): { summary: string; headline: string; details: string[] } {
  if (plans.length === 1) return { summary: plans[0].summary, headline: plans[0].summary, details: [] };
  const summary = oneLine(plans, today, tz);
  if (plans.length === 2) return { summary, headline: plans.map((p) => (p.action === 'add' ? `Added ${p.summary}` : p.summary)).join(' · '), details: [] };
  const lines = detailLines(plans, today, tz);
  const details = lines.length > SHOWN_DETAILS ? [...lines.slice(0, SHOWN_DETAILS - 1), `+${lines.length - SHOWN_DETAILS + 1} more`] : lines;
  return { summary, headline: headlineOf(plans), details };
}
