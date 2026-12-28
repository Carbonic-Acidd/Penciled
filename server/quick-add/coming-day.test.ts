import { describe, expect, it } from 'vitest';
import { comingDay } from './coming-day.js';

const SATURDAY = '2026-12-26';
const LAST_MONDAY = '2026-12-21';
const NEXT_MONDAY = '2026-12-28';
const read = (said: string, date = LAST_MONDAY, weekdays?: number[]) => comingDay(date, [said], SATURDAY, { repeatWeekdays: weekdays });

describe('comingDay', () => {
  it.each(['party for monday', 'add party mon', 'this monday 6pm', 'monday this week 5pm', 'party on monady', 'ive got a party monday', 'half past 3 monday', 'last minute party monday', 'i need a haircut monday', 'i scheduled a dentist appt monday', 'guided tour monday'])(
    'reads “%s” said on a Saturday as the Monday coming up', (said) => expect(read(said)).toBe(NEXT_MONDAY));

  it.each(['dentist last monday', 'party monday last week', 'i had lunch with sam monday', 'i was at the library monday', 'monday 5 days ago', 'went climbing monday',
    'worked out monday', 'studied with maya monday', 'i finished my run monday', 'we watched a movie monday', 'spent monday at the library'])(
    'leaves “%s” in the past', (said) => expect(read(said)).toBe(LAST_MONDAY));

  it.each(['had to move it to monday', 'the party was moved to monday'])('looks ahead for “%s”', (said) => expect(read(said)).toBe(NEXT_MONDAY));

  it.each(['party monday dec 21', 'party mon 12/21', 'party monday the 21st', 'monday 21 december'])('keeps the date said in “%s”', (said) => expect(read(said)).toBe(LAST_MONDAY));

  it('leaves today, days ahead and days nobody named alone', () => {
    expect(read('party saturday', SATURDAY)).toBe(SATURDAY);
    expect(read('party monday', NEXT_MONDAY)).toBe(NEXT_MONDAY);
    expect(read('party', LAST_MONDAY)).toBe(LAST_MONDAY);
    expect(read('party tuesday', LAST_MONDAY)).toBe(LAST_MONDAY);
  });

  it('skips whole weeks when the date is further back', () => expect(read('party monday', '2026-12-14')).toBe(NEXT_MONDAY));

  it('starts a weekly repeat today at the earliest', () => {
    expect(read('gym mwf', LAST_MONDAY, [1, 3, 5])).toBe(SATURDAY);
    expect(read('gym mwf since last week', LAST_MONDAY, [1, 3, 5])).toBe(LAST_MONDAY);
  });

  it('keeps a repeat that started in an earlier month', () => expect(read('piano every monday starting november', LAST_MONDAY, [1])).toBe(LAST_MONDAY));

  it('carries the past tense into the next part of a list, but not into a new sentence', () => {
    const after = (said: string) => comingDay(LAST_MONDAY, [said], SATURDAY, { clauseBefore: 'i had lunch with sam sunday and ' });
    expect(after('dinner with maya monday')).toBe(LAST_MONDAY);
    expect(after('i have a dentist appt monday')).toBe(NEXT_MONDAY);
  });

  it('uses the whole sentence when this part of it names no day', () => {
    expect(comingDay(LAST_MONDAY, ['lunch', 'lunch and dinner monday'], SATURDAY)).toBe(NEXT_MONDAY);
  });
});
