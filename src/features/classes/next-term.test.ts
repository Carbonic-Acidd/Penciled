import { describe, expect, it } from 'vitest';
import { draftOf, nextTerm, parseTerm, rename, setDate } from './next-term';

const sem = (name: string, start_date: string, end_date: string) => ({ name, start_date, end_date });
const offered = (today: string, semesters: ReturnType<typeof sem>[] = []) => nextTerm(today, semesters).name;
const oldSummer = sem('Summer 2025', '2025-05-05', '2025-08-15');

describe('nextTerm', () => {
  it('offers the next term with US default dates', () => {
    expect(nextTerm('2026-12-27', [])).toEqual({ name: 'Spring 2027', start: '2027-01-04', end: '2027-04-23' });
    expect(nextTerm('2027-04-20', [])).toEqual({ name: 'Fall 2027', start: '2027-09-08', end: '2027-12-17' });
  });

  it('offers a term under way until two thirds of it have passed', () => {
    expect(offered('2026-10-10')).toBe('Fall 2026');
    expect(offered('2026-11-25')).toBe('Spring 2027');
  });

  it('still offers a term when an old semester ends in a mistyped year', () => {
    const wanted = { name: 'Fall 2028', start: '2028-09-06', end: '2028-12-15' };
    expect(nextTerm('2028-04-20', [sem('Fall 2027', '2027-09-08', '20277-12-17')])).toEqual(wanted);
    expect(nextTerm('2028-04-20', [sem('Fall 2027', '0277-09-08', '2027-12-17')])).toEqual(wanted);
  });

  it('offers Summer only to someone who has had one', () => {
    expect(offered('2027-04-20')).toBe('Fall 2027');
    expect(nextTerm('2027-04-20', [oldSummer])).toEqual({ name: 'Summer 2027', start: '2027-05-03', end: '2027-08-13' });
  });

  it('shifts an earlier semester of the same season by whole weeks', () => {
    expect(nextTerm('2026-12-27', [sem('spring 2026', '2026-01-07', '2026-04-28')])).toEqual({ name: 'Spring 2027', start: '2027-01-06', end: '2027-04-27' });
  });

  it('skips a term the user has by name or by dates', () => {
    expect(offered('2026-12-27', [sem('SPRING 2027', '2027-03-01', '2027-03-02')])).toBe('Fall 2027');
    expect(offered('2026-12-27', [sem('Current semester', '2026-09-28', '2027-02-10')])).toBe('Fall 2027');
    expect(offered('2026-12-27', [sem('Winter', '2026-12-20', '2027-01-10')])).toBe('Spring 2027');
  });

  it('still offers a term when one semester spans every later year', () => {
    expect(offered('2026-12-27', [sem('Degree', '2026-01-01', '2040-01-01')])).toBe('Spring 2027');
  });
});

describe('parseTerm', () => {
  it.each(['fall 2027', "Fall '27", 'Fall ’27', 'FALL2027', 'Fall 27', '2027 Fall', 'Autumn semester 2027'])('reads %s', (name) => {
    expect(parseTerm(name)).toEqual({ season: 'Fall', year: 2027 });
  });

  it.each(['Fall', 'Fall 2', 'Fall 20', 'Fall 202', 'Fallow 2027', 'Current semester'])('leaves %s alone', (name) => {
    expect(parseTerm(name)).toBeNull();
  });
});

describe('rename', () => {
  const draft = draftOf(nextTerm('2026-12-27', []));

  it('refits the dates to a recognised name, Summer included', () => {
    expect(rename(draft, "Fall '27", [])).toMatchObject({ start: '2027-09-08', end: '2027-12-17' });
    expect(rename(draft, 'Summer 2027', [])).toMatchObject({ start: '2027-05-10', end: '2027-08-13' });
    expect(rename(draft, 'Co-op', [])).toMatchObject({ name: 'Co-op', start: '2027-01-04', end: '2027-04-23' });
  });

  it('keeps a date changed by hand', () => {
    expect(rename(setDate(draft, 'end', '2027-05-01'), 'Fall 2027', [])).toMatchObject({ start: '2027-09-08', end: '2027-05-01' });
  });
});
