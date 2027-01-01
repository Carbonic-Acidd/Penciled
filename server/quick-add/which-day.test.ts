import { describe, expect, test, vi } from 'vitest';
import { dateReadings, parseRule } from './parse-rule.js';
import { parseRequests } from './parser.js';

vi.mock('../gemini.js', () => ({ geminiEnabled: () => false, geminiJson: async () => null }));

const TZ = 'America/New_York';
const now = new Date('2027-01-12T15:15:00Z');

const read = (said: string) => {
  const { title, date, time, location } = parseRule(said, now, TZ);
  return [title, date, time, location];
};

describe('a name that looks like a date', () => {
  test.each([
    ['call april friday 3pm', 'Call april', '2027-01-15', '15:00'],
    ['coffee w may tomorrow 3pm', 'Coffee w may', '2027-01-13', '15:00'],
    ['lunch with june friday noon', 'Lunch with june', '2027-01-15', '12:00'],
    ['call jan friday', 'Call jan', '2027-01-15', null],
    ['march madness watch party march 18 7pm', 'March madness watch party', '2027-03-18', '19:00'],
    ['august wilson play friday 8pm', 'August wilson play', '2027-01-15', '20:00'],
    ['april fools party friday', 'April fools party', '2027-01-15', null],
    ["june's birthday friday", "June's birthday", '2027-01-15', null],
    ['sat prep saturday 10am', 'Sat prep', '2027-01-16', '10:00'],
    ['sun salutation yoga friday 6am', 'Sun salutation yoga', '2027-01-15', '06:00'],
    ['summer fri party fri 5pm', 'Summer fri party', '2027-01-15', '17:00'],
    ['super bowl sunday party feb 14 6pm', 'Super bowl sunday party', '2027-02-14', '18:00'],
    ['taco tuesday wed 6pm', 'Taco tuesday', '2027-01-13', '18:00'],
    ['black friday shopping nov 26', 'Black friday shopping', '2027-11-26', null],
    ['may day party may 1', 'May day party', '2027-05-01', null],
    ['lunch with june', 'Lunch with june', null, null],
    ['study for the sat', 'Study for the sat', null, null],
  ])('%s', (said, title, date, time) => {
    expect(read(said)).toEqual([title, date, time, null]);
  });

  test.each([
    ['gym sat', 'Gym', '2027-01-16', null],
    ['gym sat sun', 'Gym sun', '2027-01-16', null],
    ['trip in april', 'Trip', '2027-04-01', null],
    ['dentist may 3', 'Dentist', '2027-05-03', null],
    ['party june 3', 'Party', '2027-06-03', null],
    ['call jan 20', 'Call', '2027-01-20', null],
    ['call mom wed', 'Call mom', '2027-01-13', null],
    ['dinner fri jan 22 7pm', 'Dinner', '2027-01-22', '19:00'],
    ['sat study session for monday exam', 'Study session for monday exam', '2027-01-16', null],
    ["wed dinner with friday's winners", "Dinner with friday's winners", '2027-01-13', null],
    ['sun brunch with jess, rsvp by friday', 'Brunch with jess, rsvp by friday', '2027-01-17', null],
    ['taco tuesday at 6pm', 'Taco', '2027-01-12', '18:00'],
  ])('%s stays a date', (said, title, date, time) => {
    expect(read(said)).toEqual([title, date, time, null]);
  });
});

describe('a day and a time said apart', () => {
  test.each([
    ['3pm dentist thursday', 'Dentist', '2027-01-14', '15:00', null],
    ['jan 20 concert 8pm', 'Concert', '2027-01-20', '20:00', null],
    ['tomorrow i have lunch at noon', 'Lunch', '2027-01-13', '12:00', null],
    ['at 4 study group wed', 'Study group', '2027-01-13', '16:00', null],
    ['@7pm gym friday', 'Gym', '2027-01-15', '19:00', null],
    ['2/3 party at 9', 'Party', '2027-02-03', '09:00', null],
    ['tonight study at 9', 'Study', '2027-01-12', '21:00', null],
    ['coffee at 9 at tatte tomorrow', 'Coffee', '2027-01-13', '09:00', 'tatte'],
    ['3-4pm office hours friday', 'Office hours', '2027-01-15', '15:00', null],
    ['meet at 4 at snell tomorrow with group 7', 'Meet', '2027-01-13', '16:00', 'snell with group 7'],
  ])('%s', (said, title, date, time, location) => {
    expect(read(said)).toEqual([title, date, time, location]);
  });

  test.each([
    ["study at 5 for friday's exam", "Study for friday's exam", '2027-01-12', '17:00'],
    ['call mom at 5 about saturday', 'Call mom about saturday', '2027-01-12', '17:00'],
    ['9am standup and friday demo', 'Standup and friday demo', '2027-01-13', '09:00'],
    ['3pm call, thursday is the deadline', 'Call, thursday is the deadline', '2027-01-12', '15:00'],
    ['call dad in 20 min', 'Call dad', '2027-01-12', '10:35'],
    ['trip jan 20-23', 'Trip', '2027-01-20', null],
    ['spring break march 1 to march 8', 'Spring break', '2027-03-01', null],
  ])('%s is left alone', (said, title, date, time) => {
    expect(read(said)).toEqual([title, date, time, null]);
  });

  test('two events stay two', () => {
    const items = parseRequests('gym friday and dentist at 3pm thursday', now, TZ).map(({ rule }) => [rule.title, rule.date, rule.time]);
    expect(items).toEqual([['Gym', '2027-01-15', null], ['Dentist', '2027-01-14', '15:00']]);
  });
});

describe('day phrases', () => {
  test.each([
    ['concert two weeks from friday', 'Concert', '2027-01-29', null],
    ['concert a week from friday', 'Concert', '2027-01-22', null],
    ['concert week from friday 8pm', 'Concert', '2027-01-22', '20:00'],
    ['concert a week from today', 'Concert', '2027-01-19', null],
    ['concert 3 weeks from tomorrow', 'Concert', '2027-02-03', null],
    ['dentist day after tmrw 8pm', 'Dentist', '2027-01-14', '20:00'],
    ['concert ten weeks from friday', 'Concert', '2027-03-26', null],
  ])('%s', (said, title, date, time) => {
    expect(read(said)).toEqual([title, date, time, null]);
  });
});

describe('done sentences', () => {
  test.each([
    ['cancel lunch with june friday', '2027-01-15'],
    ['cancel 3pm dentist thursday', '2027-01-14'],
    ['cancel sat prep saturday', '2027-01-16'],
    ['skip class a week from friday', '2027-01-22'],
  ])('%s', (said, date) => {
    expect(dateReadings(said, now, TZ)[0]).toBe(date);
    expect(parseRule(said, now, TZ)).toMatchObject({ intent: 'done', date });
  });
});
