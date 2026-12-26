import type { Tables } from '../../../shared/database.types';
import type { CourseworkKind } from '../../../shared/coursework';
import { addDays, utcToZoned, weekdayOf } from '../../../shared/time';
import { formatDate } from '../../lib/format';

export type Semester = Pick<Tables<'semesters'>, 'id' | 'name' | 'start_date' | 'end_date'>;
export type DueRow = { id: string; type: CourseworkKind; title: string; due_at: string; done: boolean; color: string };
export type DueItem = DueRow & { date: string };
export type Week = { start: string; from: string; to: string; items: DueItem[] };

const WEIGHTS: Record<CourseworkKind, number> = { exam: 4, project: 3, quiz: 2, assignment: 1 };
const HEAVY_LOAD = 6;
const HEAVY_RATIO = 1.5;
const MOST_HEAVY = 3;

export const weekLoad = (items: Pick<DueItem, 'type' | 'done'>[]) => items.reduce((sum, i) => (i.done ? sum : sum + WEIGHTS[i.type]), 0);

export function heavyWeeks(weeks: Week[]): Set<string> {
  const loads = weeks.map((w) => ({ start: w.start, load: weekLoad(w.items) })).filter((w) => w.load > 0);
  const average = loads.reduce((sum, w) => sum + w.load, 0) / loads.length;
  const heavy = loads.filter((w) => w.load >= HEAVY_LOAD && w.load >= HEAVY_RATIO * average);
  return new Set(heavy.sort((a, b) => b.load - a.load || a.start.localeCompare(b.start)).slice(0, MOST_HEAVY).map((w) => w.start));
}

export function semesterWeeks(semester: Semester, rows: DueRow[], tz: string): Week[] {
  const { start_date: first, end_date: last } = semester;
  const items = rows
    .map((r) => ({ ...r, date: utcToZoned(new Date(r.due_at), tz).date }))
    .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at) || a.title.localeCompare(b.title));
  const weeks: Week[] = [];
  for (let start = addDays(first, -weekdayOf(first)); start <= last; start = addDays(start, 7)) {
    const from = start < first ? first : start;
    const saturday = addDays(start, 6);
    const to = saturday > last ? last : saturday;
    weeks.push({ start, from, to, items: items.filter((i) => i.date >= from && i.date <= to) });
  }
  return weeks;
}

export function weekDates(from: string, to: string): string {
  const day = (date: string) => formatDate(date, { month: 'short', day: 'numeric' });
  if (from === to) return day(from);
  return `${day(from)} – ${from.slice(0, 7) === to.slice(0, 7) ? Number(to.slice(8)) : day(to)}`;
}

const byStart = (a: Semester, b: Semester) => a.start_date.localeCompare(b.start_date) || a.end_date.localeCompare(b.end_date) || a.id.localeCompare(b.id);
const holds = (s: Semester, date: string) => s.start_date <= date && date <= s.end_date;

export function pickSemester(semesters: Semester[], date: string): Semester | undefined {
  const sorted = [...semesters].sort(byStart);
  const under = sorted.filter((s) => holds(s, date));
  const latest = under.find((s) => s.start_date === under.at(-1)?.start_date);
  return latest ?? sorted.find((s) => s.start_date > date) ?? sorted.sort((a, b) => a.end_date.localeCompare(b.end_date)).at(-1);
}

export function anchorFor(semesters: Semester[], target: Semester): string {
  const candidates = [target.start_date, ...semesters.map((s) => addDays(s.end_date, 1)), target.end_date];
  return candidates.find((d) => holds(target, d) && pickSemester(semesters, d)?.id === target.id) ?? target.start_date;
}

export function stepSemester(semesters: Semester[], anchor: string, dir: 1 | -1, today: string): string {
  const sorted = [...semesters].sort(byStart);
  const shown = pickSemester(semesters, anchor);
  if (!shown) return anchor;
  const now = pickSemester(semesters, today)?.id;
  for (let i = sorted.findIndex((s) => s.id === shown.id) + dir; sorted[i]; i += dir) {
    if (sorted[i].id === now) return today;
    const date = anchorFor(semesters, sorted[i]);
    if (pickSemester(semesters, date)?.id === sorted[i].id) return date;
  }
  return anchor;
}
