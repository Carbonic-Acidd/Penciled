import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseRule } from './parse-rule.js';
import { readRule, readSpan } from './span.js';

const NY = 'America/New_York';
const DEC10 = '2026-12-10T15:00:00Z';
const DEC24 = '2026-12-24T15:00:00Z';

beforeEach(() => void vi.useFakeTimers({ now: new Date(DEC10), toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

function at(iso: string): Date {
  vi.setSystemTime(new Date(iso));
  return new Date(iso);
}

describe('readSpan', () => {
  it.each<[string, string, string, string, string]>([
    [DEC10, 'cancle all my diff eq clases for the week of the 17th', '2026-12-13', '2026-12-19', 'cancle all my diff eq clases'],
    [DEC24, 'cancle all my diff eq clases for the week of the 17th', '2027-01-17', '2027-01-23', 'cancle all my diff eq clases'],
    [DEC10, 'diff eq was canceled the week of the 7th', '2026-12-06', '2026-12-12', 'diff eq was canceled'],
    [DEC24, 'diff eq was canceled the week of the 17th', '2026-12-13', '2026-12-19', 'diff eq was canceled'],
    [DEC10, 'cancel physics wk of jan 17', '2027-01-17', '2027-01-23', 'cancel physics'],
    [DEC10, 'no lab during the week of dec 21st', '2026-12-20', '2026-12-26', 'no lab'],
    [DEC24, 'no class week of dec 30', '2026-12-27', '2027-01-02', 'no class'],
    ['2026-10-20T15:00:00Z', 'cancel diff eq the week of nov 1', '2026-11-01', '2026-11-07', 'cancel diff eq'],
    [DEC10, 'cancel diff eq this week', '2026-12-06', '2026-12-12', 'cancel diff eq'],
    [DEC10, 'cancel diff eq next wk', '2026-12-13', '2026-12-19', 'cancel diff eq'],
    [DEC10, 'cancel diff eq nxt week please', '2026-12-13', '2026-12-19', 'cancel diff eq please'],
    [DEC10, 'skipped physics last week', '2026-11-29', '2026-12-05', 'skipped physics'],
    [DEC10, 'no diff eq the week after next', '2026-12-20', '2026-12-26', 'no diff eq'],
    [DEC10, 'cancel everything all week', '2026-12-06', '2026-12-12', 'cancel everything'],
    [DEC10, 'no classes the whole week', '2026-12-06', '2026-12-12', 'no classes'],
    [DEC10, 'no classes for this entire week', '2026-12-06', '2026-12-12', 'no classes'],
    [DEC10, "cancel this week's diff eq classes", '2026-12-06', '2026-12-12', 'cancel diff eq classes'],
    [DEC10, 'cancel physics for the rest of the week', '2026-12-10', '2026-12-12', 'cancel physics'],
    [DEC10, 'skipping lab rest of this week', '2026-12-10', '2026-12-12', 'skipping lab'],
    [DEC10, 'no practice this weekend', '2026-12-12', '2026-12-13', 'no practice'],
    [DEC10, 'no practice this wknd', '2026-12-12', '2026-12-13', 'no practice'],
    [DEC10, 'no practice next weekend', '2026-12-19', '2026-12-20', 'no practice'],
    ['2026-12-27T15:00:00Z', 'no practice this weekend', '2026-12-26', '2026-12-27', 'no practice'],
    ['2026-12-27T15:00:00Z', 'no practice next weekend', '2027-01-02', '2027-01-03', 'no practice'],
    ['2026-12-26T15:00:00Z', 'no practice this weekend', '2026-12-26', '2026-12-27', 'no practice'],
    [DEC10, 'cancel physics mon thru wed', '2026-12-14', '2026-12-16', 'cancel physics'],
    [DEC10, 'cancel physics monday through wednesday', '2026-12-14', '2026-12-16', 'cancel physics'],
    [DEC10, 'cancel physics monday-wednesday', '2026-12-14', '2026-12-16', 'cancel physics'],
    [DEC10, 'cancel gym friday to monday', '2026-12-11', '2026-12-14', 'cancel gym'],
    [DEC10, 'cancel gym from the 21st to the 23rd', '2026-12-21', '2026-12-23', 'cancel gym'],
    [DEC10, 'cancel gym the 28th through the 3rd', '2026-12-28', '2027-01-03', 'cancel gym'],
    [DEC10, 'cancel gym dec 21 to dec 23', '2026-12-21', '2026-12-23', 'cancel gym'],
    [DEC10, 'cancel gym december 21-23', '2026-12-21', '2026-12-23', 'cancel gym'],
    [DEC10, 'cancel gym between jan 4 and jan 8', '2027-01-04', '2027-01-08', 'cancel gym'],
    [DEC24, 'cancel gym dec 30 until jan 2', '2026-12-30', '2027-01-02', 'cancel gym'],
    [DEC10, 'cancel gym from tomorrow till tuesday', '2026-12-11', '2026-12-15', 'cancel gym'],
    [DEC10, 'cancel physics monday to friday next week', '2026-12-14', '2026-12-18', 'cancel physics'],
    [DEC10, 'cancel physics next week tue thru thu', '2026-12-15', '2026-12-17', 'cancel physics'],
    [DEC10, 'physics was canceled monday through wednesday', '2026-12-07', '2026-12-09', 'physics was canceled'],
    [DEC10, 'cancel diff eq for the next 3 days', '2026-12-10', '2026-12-12', 'cancel diff eq'],
    [DEC10, 'cancel diff eq next five days', '2026-12-10', '2026-12-14', 'cancel diff eq'],
    [DEC10, 'cancel diff eq next 60 days', '2026-12-10', '2027-02-07', 'cancel diff eq'],
    ['2026-12-11T03:30:00Z', 'cancel diff eq this week', '2026-12-06', '2026-12-12', 'cancel diff eq'],
  ])('%s: "%s" is %s to %s', (said, text, from, to, rest) => {
    expect(readSpan(text, at(said), NY)).toEqual({ from, to, rest });
  });

  it.each([
    'tomorrow', 'cancel physics monday', 'monday 3 to 5pm', 'study monday from 3 to 5pm', 'next week monday', 'monday next week',
    'cancel diff eq next week on friday', 'dentist friday 3pm', 'Week of Welcome party friday 7pm', 'Weekend brunch 11am',
    'weekly sync friday', 'cancel gym the 21st', 'essay due dec 21 to 5pm',
  ])('"%s" names no span', (text) => {
    expect(readSpan(text, at(DEC10), NY)).toBeNull();
  });
});

describe('readRule', () => {
  it.each<[string, string, string, string, string, boolean]>([
    [DEC10, 'cancle all my diff eq clases for the week of the 17th', 'Diff eq clases', '2026-12-13', '2026-12-19', true],
    [DEC24, 'cancle all my diff eq clases for the week of the 17th', 'Diff eq clases', '2027-01-17', '2027-01-23', true],
    [DEC10, 'cancel diff eq this week', 'Diff eq', '2026-12-06', '2026-12-12', false],
    [DEC10, 'cancel every diff eq lecture next wk', 'Diff eq lecture', '2026-12-13', '2026-12-19', true],
    [DEC10, 'no physics labs for the rest of the week', 'Physics labs', '2026-12-10', '2026-12-12', true],
    [DEC10, 'skipping statics mon thru wed', 'Statics', '2026-12-14', '2026-12-16', false],
    [DEC10, 'can sell my diff eq classes next week', 'Diff eq classes', '2026-12-13', '2026-12-19', true],
    [DEC10, 'diff eq was canceled the week of the 7th', 'Diff eq', '2026-12-06', '2026-12-12', false],
    [DEC10, 'cancel the whole diff eq week of dec 21', 'Diff eq', '2026-12-20', '2026-12-26', true],
    [DEC10, 'pls cancel all my classes from the 21st to the 23rd', 'Classes', '2026-12-21', '2026-12-23', true],
    [DEC10, 'physics is off between jan 4 and jan 8', 'Physics', '2027-01-04', '2027-01-08', false],
    [DEC10, 'cancel lin alg nxt wk', 'Lin alg', '2026-12-13', '2026-12-19', false],
  ])('%s: "%s" marks %s done from %s to %s', (said, text, title, date, until, every) => {
    const parse = readRule(text, at(said), NY);
    expect(parse).toMatchObject({ intent: 'done', title, date, until });
    expect(parse.every ?? false).toBe(every);
  });

  it('flags "all" on a done sentence with no span, and leaves other parses as parseRule reads them', () => {
    const now = at(DEC10);
    expect(readRule('cancel all my classes tomorrow', now, NY)).toEqual({ ...parseRule('cancel all my classes tomorrow', now, NY), every: true });
    for (const text of ['cancel diff eq monday', 'Lunch with Sam next week', 'All hands meeting friday 3pm', 'study group this week 5pm', 'mark lin alg hw done']) {
      expect(readRule(text, now, NY), text).toEqual(parseRule(text, now, NY));
    }
    expect(readRule('Lunch with Sam next week', now, NY).intent).toBe('add');
  });
});
