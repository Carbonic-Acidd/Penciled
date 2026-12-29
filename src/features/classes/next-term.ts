import { addDays, daysBetween, isRealDate, weekdayOf } from '../../../shared/time';

const SEASONS = ['Spring', 'Summer', 'Fall'] as const;
type Season = (typeof SEASONS)[number];
type Term = { season: Season; year: number };
type Dates = { start: string; end: string };
type Existing = { name: string; start_date: string; end_date: string };
export type SemesterDraft = Dates & { name: string; byHand: { start: boolean; end: boolean } };

const SEASON = '(spring|summer|fall|autumn)';
const SEASON_THEN_YEAR = new RegExp(`\\b${SEASON}(?![a-z])[^\\d'’]*(?:['’](\\d\\d)|(20\\d\\d|(?!20)\\d\\d))(?!\\d)`, 'i');
const YEAR_THEN_SEASON = new RegExp(`\\b(20\\d\\d)\\s+${SEASON}\\b`, 'i');
const ALLOWED_OVERLAP_DAYS = 14;
const MOSTLY_PASSED = 2 / 3;

const seasonOf = (word: string): Season => SEASONS.find((s) => s.toLowerCase() === word.toLowerCase()) ?? 'Fall';

export function parseTerm(name: string): Term | null {
  const after = SEASON_THEN_YEAR.exec(name);
  if (after) {
    const year = Number(after[2] ?? after[3]);
    return { season: seasonOf(after[1]), year: year < 100 ? 2000 + year : year };
  }
  const before = YEAR_THEN_SEASON.exec(name);
  return before && { season: seasonOf(before[2]), year: Number(before[1]) };
}

const onOrAfter = (date: string, weekday: number) => addDays(date, (weekday - weekdayOf(date) + 7) % 7);
const MONDAY = 1;
const FRIDAY = 5;

function usualDates({ season, year }: Term): Dates {
  switch (season) {
    case 'Spring':
      return { start: onOrAfter(`${year}-01-04`, MONDAY), end: onOrAfter(`${year}-04-23`, FRIDAY) };
    case 'Summer':
      return { start: onOrAfter(`${year}-05-04`, MONDAY), end: onOrAfter(`${year}-08-12`, FRIDAY) };
    case 'Fall': {
      const laborDay = onOrAfter(`${year}-09-01`, MONDAY);
      return { start: addDays(laborDay, 2), end: onOrAfter(`${year}-12-12`, FRIDAY) };
    }
  }
}

function termDates(term: Term, semesters: Existing[]): Dates {
  const [last] = semesters
    .flatMap((s) => {
      const past = parseTerm(s.name);
      return past && past.season === term.season && past.year < term.year && isRealDate(s.start_date) && isRealDate(s.end_date) ? [{ ...s, year: past.year }] : [];
    })
    .sort((a, b) => b.year - a.year);
  if (!last) return usualDates(term);
  const shift = 364 * (term.year - last.year);
  return { start: addDays(last.start_date, shift), end: addDays(last.end_date, shift) };
}

function isTaken(term: Term, { start, end }: Dates, semesters: Existing[]) {
  return semesters.some((s) => {
    const theirs = parseTerm(s.name);
    if (theirs && theirs.season === term.season && theirs.year === term.year) return true;
    const from = s.start_date > start ? s.start_date : start;
    const to = s.end_date < end ? s.end_date : end;
    return daysBetween(from, to) >= ALLOWED_OVERLAP_DAYS;
  });
}

export function nextTerm(today: string, semesters: Existing[]) {
  const hadSummer = semesters.some((s) => parseTerm(s.name)?.season === 'Summer');
  const seasons = SEASONS.filter((season) => hadSummer || season !== 'Summer');
  const thisYear = Number(today.slice(0, 4));
  const upcoming = Array.from({ length: semesters.length + 3 }, (_, i) => thisYear + i)
    .flatMap((year) => seasons.map((season) => ({ season, year })))
    .map((term) => ({ term, dates: termDates(term, semesters) }))
    .filter(({ dates }) => daysBetween(dates.start, today) <= daysBetween(dates.start, dates.end) * MOSTLY_PASSED);
  const { term, dates } = upcoming.find(({ term, dates }) => !isTaken(term, dates, semesters)) ?? upcoming[0];
  return { name: `${term.season} ${term.year}`, ...dates };
}

export const draftOf = (offer: Dates & { name: string }): SemesterDraft => ({ ...offer, byHand: { start: false, end: false } });

export function rename(draft: SemesterDraft, name: string, semesters: Existing[]): SemesterDraft {
  const term = parseTerm(name);
  if (!term) return { ...draft, name };
  const fit = termDates(term, semesters);
  return { ...draft, name, start: draft.byHand.start ? draft.start : fit.start, end: draft.byHand.end ? draft.end : fit.end };
}

export const setDate = (draft: SemesterDraft, key: keyof Dates, value: string): SemesterDraft =>
  ({ ...draft, [key]: value, byHand: { ...draft.byHand, [key]: true } });
