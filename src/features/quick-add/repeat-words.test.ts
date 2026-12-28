import { describe, expect, it } from 'vitest';
import { everyDays, splitSummary } from './repeat-words';

describe('what a repeat’s toast says', () => {
  it('reads the days out in full', () => {
    expect(everyDays([1])).toBe('every Monday');
    expect(everyDays([0, 6])).toBe('every Sunday and Saturday');
    expect(everyDays([1, 3, 5])).toBe('every Monday, Wednesday, and Friday');
    expect(everyDays([1, 2, 3, 4, 5])).toBe('every weekday');
    expect(everyDays([0, 1, 2, 3, 4, 5, 6])).toBe('every day');
  });

  it('takes the days out of the summary', () => {
    const repeat = { weekdays: [1, 5], until: '2027-04-28' };
    expect(splitSummary({ title: 'Mon, Fri club', summary: 'Mon, Fri club at Marino Mon, Fri 7–8am until Apr 28' }, repeat)).toEqual({ what: 'Mon, Fri club at Marino', when: '7–8am until Apr 28' });
    expect(splitSummary({ title: 'Gym', summary: 'Gym' }, repeat)).toEqual({ what: 'Gym', when: '' });
  });
});
