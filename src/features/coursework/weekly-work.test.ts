import { describe, expect, it } from 'vitest';
import { weeklyTitles, weeksFrom } from './weekly-work';

describe('weeksFrom', () => {
  it('lists the same weekday every week through the last day, that day included', () => {
    expect(weeksFrom('2026-10-22', '2026-11-12')).toEqual(['2026-10-22', '2026-10-29', '2026-11-05', '2026-11-12']);
    expect(weeksFrom('2026-10-22', '2026-11-11')).toHaveLength(3);
  });
  it('is empty when the first date is after the last day', () => {
    expect(weeksFrom('2026-12-20', '2026-12-10')).toEqual([]);
  });
  it('covers a year-long class, and a half-typed year never floods the form', () => {
    expect(weeksFrom('2026-09-03', '2027-06-24')).toHaveLength(43);
    expect(weeksFrom('0202-01-07', '2026-12-10')).toHaveLength(53);
  });
  it('is empty for a year with an extra digit', () => {
    expect(weeksFrom('12026-10-22', '2026-12-10')).toEqual([]);
  });
});

describe('weeklyTitles', () => {
  it('counts up from the number the title ends in', () => {
    expect(weeklyTitles('Homework 3 ', 3)).toEqual(['Homework 3', 'Homework 4', 'Homework 5']);
    expect(weeklyTitles('HW9', 2)).toEqual(['HW9', 'HW10']);
  });
  it('keeps leading zeros', () => {
    expect(weeklyTitles('Lab 09', 2)).toEqual(['Lab 09', 'Lab 10']);
  });
  it('repeats a title with no number at the end, a course code included', () => {
    expect(weeklyTitles('CS 3500 reading', 2)).toEqual(['CS 3500 reading', 'CS 3500 reading']);
  });
});
