import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseRule } from './parse-rule.js';

const NY = 'America/New_York';
const now = new Date('2027-01-12T15:15:00Z');

type Row = [said: string, title: string, date: string | null, time: string | null, minutes: number | null, location?: string];

const read: Row[] = [
  ['dinner w mom friday 630', 'Dinner w mom', '2027-01-15', '18:30', null],
  ['meeting thurs at 1030', 'Meeting', '2027-01-14', '10:30', null],
  ['lunch at 1230 tomorrow', 'Lunch', '2027-01-13', '12:30', null],
  ['standup at 1600 friday', 'Standup', '2027-01-15', '16:00', null],
  ['standup friday 1600', 'Standup', '2027-01-15', '16:00', null],
  ['run friday 0600', 'Run', '2027-01-15', '06:00', null],
  ['coffee tomorrow @ 930 with jess', 'Coffee with jess', '2027-01-13', '09:30', null],
  ['work 9-5 tomorrow', 'Work', '2027-01-13', '09:00', 480],
  ['career fair 1/20 12-4', 'Career fair', '2027-01-20', '12:00', 240],
  ['work sat 10-6', 'Work', '2027-01-16', '10:00', 480],
  ['office hours 1-2 thursday', 'Office hours', '2027-01-14', '13:00', 60],
  ['office hours with TA wed 4-5 in ISEC 102', 'Office hours with TA', '2027-01-13', '16:00', 60, 'ISEC 102'],
  ['tutoring from 3-4', 'Tutoring', '2027-01-12', '15:00', 60],
  ['party friday 8-11', 'Party', '2027-01-15', '20:00', 180],
  ['study group wed 4', 'Study group', '2027-01-13', '16:00', null],
  ['breakfast sat 9', 'Breakfast', '2027-01-16', '09:00', null],
  ['room 204 meeting wed 4', 'Room 204 meeting', '2027-01-13', '16:00', null],
  ['dentist thursday at three', 'Dentist', '2027-01-14', '15:00', null],
  ['dinner at seven tomorrow', 'Dinner', '2027-01-13', '19:00', null],
  ['dentist thursday three pm', 'Dentist', '2027-01-14', '15:00', null],
  ['dentist thursday at three thirty', 'Dentist', '2027-01-14', '15:30', null],
  ['dentist thursday nine fifteen', 'Dentist', '2027-01-14', '09:15', null],
  ['dentist thursday half past 3', 'Dentist', '2027-01-14', '15:30', null],
  ['dentist thursday quarter past three', 'Dentist', '2027-01-14', '15:15', null],
  ['dentist thursday quarter to 4', 'Dentist', '2027-01-14', '15:45', null],
  ['dentist thursday 15h', 'Dentist', '2027-01-14', '15:00', null],
  ['movie 7ish saturday', 'Movie', '2027-01-16', '19:00', null],
  ['movie around 7 saturday', 'Movie', '2027-01-16', '19:00', null],
  ['gym tomorrow about 7', 'Gym', '2027-01-13', '07:00', null],
  ['drinks friday ~9', 'Drinks', '2027-01-15', '21:00', null],
  ['study tmrw 5pm 2h', 'Study', '2027-01-13', '17:00', 120],
  ['study tmrw 5pm for 1h30m', 'Study', '2027-01-13', '17:00', 90],
  ['study tmrw 5pm for an hour and 15 minutes', 'Study', '2027-01-13', '17:00', 75],
  ['study tmrw 5pm 90 min', 'Study', '2027-01-13', '17:00', 90],
  ['study 2 hrs tomorrow at 5', 'Study', '2027-01-13', '17:00', 120],
  ['yoga 45 min friday', 'Yoga', '2027-01-15', null, 45],
  ['class dinner saturday 7', 'Class dinner', '2027-01-16', '19:00', null],
  ['movie sat 7:30', 'Movie', '2027-01-16', '19:30', null],
  ['dinner at 7', 'Dinner', '2027-01-12', '19:00', null],
  ['party friday 7 to 9', 'Party', '2027-01-15', '19:00', 120],
  ['breakfast friday at 6', 'Breakfast', '2027-01-15', '06:00', null],
  ['math hw due friday 11:59', 'Math hw', '2027-01-15', '23:59', null],
  ['math hw due friday midnight', 'Math hw', '2027-01-15', '23:59', null],
  ['math hw due midnight friday', 'Math hw', '2027-01-15', '23:59', null],
  ['math hw due eod friday', 'Math hw', '2027-01-15', '23:59', null],
  ['math hw due end of day tomorrow', 'Math hw', '2027-01-13', '23:59', null],
  ['submit fafsa by eod friday', 'Submit fafsa', '2027-01-15', '23:59', null],
  ['lab due friday at midnight', 'Lab', '2027-01-15', '23:59', null],
  ['dinner at 630 with mom friday', 'Dinner with mom', '2027-01-15', '18:30', null],
  ['meet at 1030 with sam thursday', 'Meet with sam', '2027-01-14', '10:30', null],
  ['lunch at 1230 with priya on the 20th', 'Lunch with priya', '2027-01-20', '12:30', null],
  ['dentist at three with dr lee friday', 'Dentist with dr lee', '2027-01-15', '15:00', null],
  ['study at 730 in snell friday', 'Study', '2027-01-15', '07:30', null, 'snell'],
  ['gym 7ish with sam saturday', 'Gym with sam', '2027-01-16', '07:00', null],
  ['meet ~5 with sam friday', 'Meet with sam', '2027-01-15', '17:00', null],
  ['dinner around 7 with alex saturday', 'Dinner with alex', '2027-01-16', '19:00', null],
  ['sleep 10-6 friday', 'Sleep', '2027-01-15', '10:00', 480],
  ['study 1-2 thursday', 'Study', '2027-01-14', '13:00', 60],
  ['2 hour exam friday 3pm', 'Exam', '2027-01-15', '15:00', 120],
  ['quiz friday 1-2', 'Quiz', '2027-01-15', '13:00', 60],
  ['tutoring friday from 3-4', 'Tutoring', '2027-01-15', '15:00', 60],
  ['tutoring from 3-4 tomorrow', 'Tutoring', '2027-01-13', '15:00', 60],
];

const kept = [
  'route 128 friday', 'sat 1400 score', 'room 204 friday', 'chem 1151 friday', 'friday chem 1151', 'cs 2500 friday', 'textbook $630 friday',
  'meet friday at 1600 pennsylvania ave', 'friday 100 push ups', 'reunion jan 20 2025',
  'read pages 20-40 by friday', 'trip jan 20-23', 'ch 4-5 due friday', 'problems 1-10', 'hw 4-5 due friday', 'hw 4-5 friday', 'read 2-3 pages friday',
  'jan 4 party', 'party jan 4', 'hw 4 friday', 'group 7', 'gym 7', 'bball saturday 3 on 3', 'pizza friday 2 for $5',
  'one on one friday', 'three musketeers saturday', 'lunch at one medical friday', 'dinner at Five Guys friday',
  'book about 9 lives', 'essay about 7 wonders', 'eod sync', 'end of day sale friday',
  'problem set 1-2 friday', 'quiz 1-2 friday', 'exam 2-3 friday', 'lab report 3-4 friday', 'worksheet 5-6 friday', 'assignments 2-3 friday',
  'sec 2-3 friday', 'chap 2-3 friday', 'slides 3-4 friday', 'q 1-5 friday', 'parts 1-2 friday', 'ex 3-4 friday', 'act 1-2 friday',
  'episodes 3-4 friday', 'verses 1-5 friday', 'lessons 4-5 friday', 'cancel problem set 1-2 friday', 'friday 2-1 hockey', 'monday 1-2 punch',
  'at one with nature yoga friday', 'sets 3-4 friday', 'level 1-2 friday', 'gate 3-4 friday', 'math 2-3 friday', 'advisor 1-1 friday', 'friday 1-1 with advisor',
  'friday 3 in a row', 'worry about 1 friday', 'talk about 5 friday', 'friday 8 ball', 'friday 7 minute workout',
];

describe('clock times and lengths said any ordinary way', () => {
  beforeEach(() => void vi.useFakeTimers({ now, toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());

  it.each(read)('%s', (said, title, date, time, durationMinutes, location) => {
    expect(parseRule(said, new Date(), NY)).toMatchObject({ title, date, time, durationMinutes, location: location ?? null });
  });

  it.each(kept)('%s has no time or length to read', (said) => {
    expect(parseRule(said, new Date(), NY)).toMatchObject({ time: null, durationMinutes: null });
  });

  it.each(['study 2 hrs', 'gym at 24h fitness', 'meeting for two', 'dinner for 4-5 friday'])('%s reads as it did before', (said) => {
    expect(parseRule(said, new Date(), NY).title).not.toMatch(/at \d/);
  });

  it.each([
    ['study for an hour and a half tomorrow 5pm', 90],
    ['study for half an hour tomorrow 5pm', 30],
    ['study for 1.5 hours tomorrow 5pm', 90],
    ['study 1h 30 min tomorrow 5pm', 90],
  ])('%s lasts %i minutes', (said, durationMinutes) => {
    expect(parseRule(said, new Date(), NY)).toMatchObject({ title: 'Study', time: '17:00', durationMinutes });
  });

  it.each([
    ['2027-01-12T15:00:00Z', 'tutoring from 3-4', '2027-01-12'],
    ['2027-01-12T21:30:00Z', 'tutoring from 3-4', '2027-01-13'],
  ])('at %s "%s" with no day is the next 3pm', (at, said, date) => {
    vi.setSystemTime(new Date(at));
    expect(parseRule(said, new Date(), NY)).toMatchObject({ date, time: '15:00', durationMinutes: 60 });
  });

  it.each([
    'brunch friday 2 for 1', 'tacos tuesday 2 for 1', 'bball friday 3 for 3', 'donuts friday 6 for 5', 'dinner friday 4 for 4', 'table for two tomorrow 7',
  ])('%s gets no invented time', (said) => {
    expect(parseRule(said, new Date(), NY).time).toBeNull();
  });

  it.each([
    ['friday 7 minute workout', '7 minute workout', '2027-01-15', null],
    ['5 hour energy restock friday', 'Energy restock friday', '2027-01-12', '15:15'],
    ['due diligence midnight party friday', 'Due diligence party friday', '2027-01-13', '00:00'],
  ])('%s keeps its name', (said, title, date, time) => {
    expect(parseRule(said, new Date(), NY)).toMatchObject({ title, date, time });
  });

  it.each([
    ['call in about 30 min tonight', '2027-01-12'],
    ['call in like 2 hours tonight', '2027-01-12'],
    ['call within 2 hours today', '2027-01-12'],
  ])('%s counts from now, not as a length', (said, date) => {
    expect(parseRule(said, new Date(), NY)).toMatchObject({ date, durationMinutes: null });
  });

  it('leaves an event at midnight alone', () => {
    expect(parseRule('party midnight saturday', new Date(), NY)).toMatchObject({ date: '2027-01-16', time: '00:00' });
  });

  it('leaves "gym at 7" as the morning and "call dad in 2 hrs" as two hours from now', () => {
    expect(parseRule('gym at 7', new Date(), NY)).toMatchObject({ time: '07:00' });
    expect(parseRule('call dad in 2 hrs', new Date(), NY)).toMatchObject({ time: '12:15', durationMinutes: null });
  });
});
