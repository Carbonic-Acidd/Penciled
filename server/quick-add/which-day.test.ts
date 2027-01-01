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
    ['take the sat march 13', 'Take the sat', '2027-03-13', null],
    ['sat exam saturday 9am', 'Sat exam', '2027-01-16', '09:00'],
    ['sat words fri', 'Sat words', '2027-01-15', null],
    ['sun bear talk friday', 'Sun bear talk', '2027-01-15', null],
    ['sun screen run tomorrow', 'Sun screen run', '2027-01-13', null],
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
    ['2/3 study hall at 9', 'Study hall', '2027-02-03', '09:00', null],
    ['tonight study at 9', 'Study', '2027-01-12', '21:00', null],
    ['coffee at 9 at tatte tomorrow', 'Coffee', '2027-01-13', '09:00', 'tatte'],
    ['3-4pm office hours friday', 'Office hours', '2027-01-15', '15:00', null],
    ['go to the fri social 8pm', 'Go to the social', '2027-01-15', '20:00', null],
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
    ['week from friday concert 8pm', 'Concert', '2027-01-22', '20:00'],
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

describe('a sentence that was already right stays right', () => {
  const asBefore = (said: string, date: string | null, time: string | null, intent = 'add') =>
    expect(parseRule(said, now, TZ)).toMatchObject({ intent, date, time });

  test.each([
    ['cancel the wed lab', '2027-01-13'],
    ['cancel the fri lecture', '2027-01-15'],
    ['delete the sat shift', '2027-01-16'],
    ['finished the wed worksheet', '2027-01-13'],
  ])('%s', (said, date) => asBefore(said, date, null, 'done'));

  test.each([
    ['bring laptop to the wed seminar', '2027-01-13', null],
    ['the wed meeting at 3pm', '2027-01-13', '15:00'],
    ['go to the fri social 8pm', '2027-01-15', '20:00'],
    ['sun meal prep so tomorrow is easy', '2027-01-17', null],
    ['sat hike if not raining tomorrow', '2027-01-16', null],
    ['sat shopping cuz party tonight', '2027-01-16', null],
    ['sat off work tomorrow', '2027-01-16', null],
    ['wed review monday notes', '2027-01-13', null],
    ['wed lab moved from monday', '2027-01-13', null],
    ['fri class moved to monday', '2027-01-15', null],
    ['wed meeting to plan friday', '2027-01-13', null],
    ['wed discuss friday trip', '2027-01-13', null],
    ['sat game vs harvard, bus leaves friday', '2027-01-16', null],
    ['sat exam review', '2027-01-16', null],
    ['mon cheri dinner', '2027-01-18', null],
    ['finals week from monday', '2027-01-18', null],
    ['dead week from monday', '2027-01-18', null],
    ['spirit week from monday', '2027-01-18', null],
    ['rush week from friday', '2027-01-15', null],
    ['concert week from friday 8pm', '2027-01-15', '20:00'],
    ['out of town for a week from friday', '2027-01-15', null],
    ['take meds at 9pm every day until friday', '2027-01-12', '21:00'],
    ['call at 3 regarding friday', '2027-01-12', '15:00'],
    ['at 5 remind me that rent is due friday', '2027-01-12', '17:00'],
    ['alarm at 7 so i can make friday flight', '2027-01-13', '07:00'],
    ['breakfast at 9 prior to sat exam', '2027-01-13', '09:00'],
    ['email at 9am: friday plans', '2027-01-13', '09:00'],
    ['track meet may third', '2027-05-03', null],
    ['march on friday', '2027-03-01', null],
    ['may need to leave friday', '2027-01-15', null],
    ['midnight party friday', '2027-01-13', '00:00'],
    ['at 4 plan friday', '2027-01-12', '16:00'],
    ['at 3 tell mom i land friday', '2027-01-12', '15:00'],
    ['at 10 book friday flight', '2027-01-13', '10:00'],
    ['sat practice, bus leaves friday', '2027-01-16', null],
    ['sat math hw due monday', '2027-01-16', null],
    ['sat scores due march 3', '2027-01-16', null],
  ])('%s', (said, date, time) => asBefore(said, date, time));

  test.each([
    ['3pm cancel friday', 'Friday'],
    ["today's standup at 9", "'s standup"],
  ])('%s keeps its title', (said, title) => {
    expect(parseRule(said, now, TZ).title).toBe(title);
  });

  test('a day and a bare time at a place get a short title', () => {
    expect(read('tomorrow at the gym at 6')).toEqual(['Gym', '2027-01-13', '18:00', 'the gym']);
  });
});

test.each([
  ['3pm dentist for 2 hours thursday'],
  ['3pm dentist thursday for 2 hours'],
  ['dentist thursday for 2 hours 3pm'],
])('a length between the pieces is kept: %s', (said) => {
  expect(parseRule(said, now, TZ)).toMatchObject({ title: 'Dentist', date: '2027-01-14', time: '15:00', durationMinutes: 120 });
});

describe('a second thing said with only a time', () => {
  const both = (said: string) => parseRequests(said, now, TZ).map(({ rule }) => [rule.title, rule.date, rule.time]);

  test.each([
    ['gym friday 6am and dentist 3pm', ['Gym', '2027-01-15', '06:00'], ['Dentist', '2027-01-15', '15:00']],
    ['friday gym 6am and dentist 3pm', ['Gym', '2027-01-15', '06:00'], ['Dentist', '2027-01-15', '15:00']],
    ['tomorrow lunch at noon and gym at 6pm', ['Lunch', '2027-01-13', '12:00'], ['Gym', '2027-01-13', '18:00']],
    ['jan 20 concert 8pm and dinner 6pm', ['Concert', '2027-01-20', '20:00'], ['Dinner', '2027-01-20', '18:00']],
    ['gym next friday 6am then dentist 3pm', ['Gym', '2027-01-22', '06:00'], ['Dentist', '2027-01-22', '15:00']],
  ])('%s is on the day just named', (said, first, second) => {
    expect(both(said)).toEqual([first, second]);
  });

  test.each([
    ['gym friday 6am and call mom in 20 min', '2027-01-12'],
    ['gym friday 6am; call mom 3pm', '2027-01-12'],
    ['gym friday 6am and dentist monday 3pm', '2027-01-18'],
  ])('%s keeps its own day', (said, date) => {
    expect(both(said)[1][1]).toBe(date);
  });
});
