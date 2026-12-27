import { afterEach, describe, expect, it, vi } from 'vitest';
import { stripTrigger } from '../../shared/quick-add.js';
import { dateReadings, doneCue, isDoneSentence, isEmptyDoneTitle, normalizeWords, parseRule, doneFallback } from './parse-rule.js';

const NY = 'America/New_York';
const now = new Date('2026-12-15T15:00:00Z'); // Tue Dec 15, 10am in New York

describe('stripTrigger', () => {
  it('strips only add/create/schedule, never generate', () => {
    expect(stripTrigger('Add dentist Friday')).toBe('dentist Friday');
    expect(stripTrigger('create: standup')).toBe('standup');
    expect(stripTrigger('Schedule call')).toBe('call');
    expect(stripTrigger('Generate club meeting')).toBe('Generate club meeting');
    expect(stripTrigger('Address book cleanup')).toBe('Address book cleanup');
  });
});

describe('parseRule', () => {
  it('a bare weekday said on that weekday is today, morning or evening; with "next" or a time gone by, next week', () => {
    // chrono also reads the system clock, so it's set to the same moment.
    const at = (iso: string) => (vi.useFakeTimers({ now: new Date(iso), toFake: ['Date'] }), new Date());
    const satMorning = at('2026-12-19T12:00:00Z'); // Saturday 7am in New York
    expect(parseRule('Skip day party saturday', satMorning, NY, { asAdd: true })).toMatchObject({ date: '2026-12-19', time: null });
    const satEvening = at('2026-12-19T23:00:00Z'); // Saturday 6pm in New York
    expect(parseRule('Skip day party saturday', satEvening, NY, { asAdd: true })).toMatchObject({ date: '2026-12-19', time: null });
    expect(parseRule('Skip day party next saturday', satEvening, NY, { asAdd: true }).date).not.toBe('2026-12-19');
    expect(parseRule('Brunch saturday 10am', satEvening, NY)).toMatchObject({ date: '2026-12-26', time: '10:00' });
    expect(parseRule('Movie friday', satEvening, NY)).toMatchObject({ date: '2026-12-25' });
  });
  afterEach(() => void vi.useRealTimers());

  it.each([
    ['2027-01-12T20:00:00Z', 'Dentist at 5', '2027-01-12', '17:00'],
    ['2027-01-12T14:00:00Z', 'Meeting 3:30', '2027-01-12', '15:30'],
    ['2027-01-12T20:00:00Z', 'Dentist tuesday at 5', '2027-01-12', '17:00'],
    ['2027-01-12T23:00:00Z', 'Dentist at 5', '2027-01-13', '17:00'],
    ['2027-01-12T23:00:00Z', 'Dentist tuesday at 5', '2027-01-19', '17:00'],
    ['2027-01-12T20:00:00Z', 'Dentist next tuesday at 5', '2027-01-19', '17:00'],
    ['2027-01-12T20:00:00Z', 'Dentist the following tuesday at 5', '2027-01-19', '17:00'],
    ['2027-01-12T20:00:00Z', 'Dentist wednesday at 5', '2027-01-13', '17:00'],
    ['2027-01-12T20:00:00Z', 'Dentist tomorrow at 5', '2027-01-13', '17:00'],
    ['2027-01-12T20:00:00Z', 'Dentist jan 20 at 5', '2027-01-20', '17:00'],
    ['2027-01-12T20:00:00Z', 'Rent due next month at 5', '2027-02-12', '17:00'],
    ['2027-01-12T20:00:00Z', 'Dentist in 2 months at 5', '2027-03-12', '17:00'],
    ['2027-01-12T20:00:00Z', 'Party in march at 5', '2027-03-01', '17:00'],
    ['2027-01-12T20:00:00Z', 'Dentist next year at 5', '2028-01-12', '17:00'],
    ['2027-01-12T20:00:00Z', 'Dentist in 2 weeks at 5', '2027-01-26', '17:00'],
    ['2027-01-12T20:00:00Z', 'Run at 5am', '2027-01-13', '05:00'],
    ['2027-01-12T20:00:00Z', 'Party saturday at 5', '2027-01-16', '17:00'],
    ['2027-01-13T03:30:00Z', 'Call mom at 4', '2027-01-13', '16:00'],
  ])('an afternoon time without pm is the next one still to come: at %s, "%s" is %s %s', (at, text, date, time) => {
    vi.useFakeTimers({ now: new Date(at), toFake: ['Date'] });
    expect(parseRule(text, new Date(), NY)).toMatchObject({ date, time });
  });
  it('keeps "Generate" in the title (it is a club name)', () => {
    expect(parseRule('Generate club meeting Wednesday 7pm in Curry', now, NY)).toEqual({
      intent: 'add', title: 'Generate club meeting', kind: 'event', date: '2026-12-16', time: '19:00', durationMinutes: null, location: 'Curry',
    });
  });

  it('parses the PRD example with "on" and a duration', () => {
    expect(parseRule('Generate club meeting on Wednesday 7pm for one hour in Curry.', now, NY)).toMatchObject({
      title: 'Generate club meeting', date: '2026-12-16', time: '19:00', durationMinutes: 60, location: 'Curry',
    });
  });

  it('handles "at" locations, minutes and a stripped trigger', () => {
    expect(parseRule('Add dinner with Sam at Tatte Friday 6:30pm for 90 minutes', now, NY)).toMatchObject({
      title: 'Dinner with Sam', date: '2026-12-18', time: '18:30', durationMinutes: 90, location: 'Tatte',
    });
  });

  it('understands half hours and time ranges', () => {
    expect(parseRule('Coffee chat tomorrow 3pm for half an hour', now, NY)).toMatchObject({ date: '2026-12-16', time: '15:00', durationMinutes: 30 });
    expect(parseRule('Review session Thursday 5-7pm', now, NY)).toMatchObject({ date: '2026-12-17', time: '17:00', durationMinutes: 120 });
  });

  it.each([
    ['Dentist Feb 29 2027 at 3pm', 'There’s no February 29 in 2027, so nothing was added.'],
    ['Dentist Feb 29, 2027 3pm', 'There’s no February 29 in 2027, so nothing was added.'],
    ['Dentist Feb 29 at 3pm', 'There’s no February 29 in 2027, so nothing was added.'],
    ['Dentist 2/29 3pm', 'There’s no February 29 in 2027, so nothing was added.'],
    ['Dentist 2/29/27 3pm', 'There’s no February 29 in 2027, so nothing was added.'],
    ['Dentist 2027-02-30 3pm', 'There’s no February 30 in 2027, so nothing was added.'],
    ['Dentist Feb 30 at 3pm', 'There’s no February 30, so nothing was added.'],
    ['Dentist febuary 30th', 'There’s no February 30, so nothing was added.'],
    ['Dentist 30 Feb 3pm', 'There’s no February 30, so nothing was added.'],
    ['Dentist on the 31st of April at noon', 'There’s no April 31, so nothing was added.'],
    ['Dentist 6/31', 'There’s no June 31, so nothing was added.'],
    ['Dentist Jan 32 at 3pm', 'There’s no January 32, so nothing was added.'],
    ['Dentist friday Feb 30 3pm', 'There’s no February 30, so nothing was added.'],
    ['Trip Feb 28 to Feb 30', 'There’s no February 30, so nothing was added.'],
    ['Trip Feb 28-30', 'There’s no February 30, so nothing was added.'],
    ['cancel dentist Feb 30', 'There’s no February 30, so nothing was changed.'],
    ['Statics homework due 2/30', 'There’s no February 30, so nothing was added.'],
    ['Essay due 6/31 at 5pm', 'There’s no June 31, so nothing was added.'],
    ['Lab report due on 11/31 5pm', 'There’s no November 31, so nothing was added.'],
    ['Finish problem set by 4/31', 'There’s no April 31, so nothing was added.'],
  ])('%s: that day does not exist', (text, refusal) => {
    expect(parseRule(text, now, NY).refusal).toBe(refusal);
  });

  it.each([
    ['Dentist Feb 29 2028 at 3pm', '2028-02-29', '15:00'],
    ['Dentist Feb 28 3pm', '2027-02-28', '15:00'],
    ['Dentist Jan 31 3pm', '2027-01-31', '15:00'],
    ['Dentist the 31st', '2026-12-31', null],
    ['Call with April 31 min tomorrow 3pm', '2026-12-16', '15:00'],
  ])('%s: a real day', (text, date, time) => {
    const parsed = parseRule(text, now, NY);
    expect(parsed).toMatchObject({ date, time });
    expect(parsed.refusal).toBeUndefined();
  });

  it('Feb 29 with no year: the leap day when it is the next one, or the one just gone for a done sentence', () => {
    const at = (iso: string) => (vi.useFakeTimers({ now: new Date(iso), toFake: ['Date'] }), new Date());
    const before = at('2028-02-01T15:00:00Z');
    expect(parseRule('Dentist Feb 29 3pm', before, NY)).toMatchObject({ date: '2028-02-29', time: '15:00' });
    const after = at('2028-03-05T15:00:00Z');
    expect(parseRule('Dentist Feb 29 3pm', after, NY).refusal).toBe('There’s no February 29 in 2029, so nothing was added.');
    expect(parseRule('canceled dentist Feb 29', after, NY).refusal).toBeUndefined();
  });

  it.each([
    'Study from 5pm to 3pm tomorrow', 'Study tomorrow 5pm-3pm', 'Study from 5pm until 3pm tomorrow', 'Study 17:00 to 15:00 tomorrow', 'Study 5-3pm tomorrow',
    'Study 8am to 7am friday', 'Study 1pm to 11am friday', 'Study 10pm to 12pm friday', 'Study friday dec 18 5pm to 3pm', 'Study dec 20 5pm to dec 19 3pm',
  ])('%s: ends before it starts', (text) => {
    expect(parseRule(text, now, NY).refusal).toBe('That ends before it starts, so nothing was added.');
  });

  it.each([
    ['Study 10pm to 2am tomorrow', '22:00', 240],
    ['Study 10pm to 2 tomorrow', '22:00', 240],
    ['Party 10 to 2 tonight', '22:00', 240],
    ['Party 10-2am tomorrow', '22:00', 240],
    ['Study 6pm to 12am tomorrow', '18:00', 360],
    ['Sleepover 6pm to 9am friday', '18:00', 900],
    ['Retreat friday 5pm to saturday 3pm', '17:00', 1320],
    ['Study 11-1pm tomorrow', '11:00', 120],
    ['Study 11:30-12:30pm tomorrow', '11:30', 60],
    ['Study 11am-1 friday', '11:00', 120],
    ['Study 10 to 2 tomorrow', '10:00', 240],
    ['Work 9 to 5 tomorrow', '09:00', 480],
    ['Study 12 to 1 friday', '12:00', 60],
    ['Study 12-1pm friday', '12:00', 60],
    ['Study 3 to 5 tomorrow', '15:00', 120],
    ['Gym 6-8am tomorrow', '06:00', 120],
    ['Study tonight 8 to 12', '20:00', 240],
    ['Study friday night 8 to 12', '20:00', 240],
    ['Party tomorrow night 10 to 12', '22:00', 120],
    ['Study tomorrow evening 7 to 12', '19:00', 300],
    ['Movie marathon noon to 2am saturday', '12:00', 840],
    ['Party 9pm-12 friday', '21:00', 180],
    ['Work 5pm-12 friday', '17:00', 420],
    ['Party friday 7:30pm - 12:30', '19:30', 300],
    ['Sleepover saturday 8pm to noon', '20:00', 960],
    ['Study noon to 3pm', '12:00', 180],
    ['Lunch noon to 1 friday', '12:00', 60],
    ['Study 6pm to midnight tomorrow', '18:00', 360],
    ['Flight monday 11pm to 5am tuesday', '23:00', 360],
    ['Study tomorrow morning 9 to 12pm', '09:00', 180],
    ['Run tomorrow morning 6 to 7am', '06:00', 60],
    ['Party tonight 1 to 3am', '01:00', 120],
    ['Shift 6-2pm friday', '06:00', 480],
    ['Drive tonight until 2am', null, null],
    ['Work 5 to noon friday', '05:00', 420],
    ['Work 9 to noon friday', '09:00', 180],
    ['Class 12:00-00:00 friday', '12:00', 720],
    ['Class 20:00-12:00 friday', '20:00', 960],
    ['Class 13:00-15:00 friday', '13:00', 120],
    ['Shift 6:00-14:00 tomorrow', '06:00', 480],
    ['Shift 05:30-13:30 tomorrow', '05:30', 480],
    ['Shift 22:00-6:00 friday', '22:00', 480],
    ['Party 20:00-02:00 tonight', '20:00', 360],
    ['Party 21:30-00:15 tonight', '21:30', 165],
    ['Party 5pm to 00:30 tonight', '17:00', 450],
    ['Party 21:00 to 2 tonight', '21:00', 300],
    ['Study noon to midnight dec 18', '12:00', 720],
    ['Study dec 18 noon to midnight', '12:00', 720],
    ['Study friday noon to midnight', '12:00', 720],
    ['Work 8:30 - midnight dec 18', '20:30', 210],
    ['Study 00:00 to noon tomorrow', '00:00', 720],
    ['Study 00:30 to noon tomorrow', '00:30', 690],
    ['Party 6 to 22:00 friday', '18:00', 240],
    ['Dinner friday 5pm to 7', '17:00', 120],
    ['Dinner 5pm friday to 7pm', '17:00', 120],
    ['Study 9am to 9 friday', '09:00', 720],
    ['Shift 17:30 to 5 friday', '17:30', 690],
    ['Class friday 01:35-02:40pm', '13:35', 65],
    ['Lab friday 06:00-07:30pm', '18:00', 90],
    ['Study tonight 07:00-09:00', '19:00', 120],
    ['Study tomorrow afternoon 02:00-04:00', '14:00', 120],
    ['Class friday 03:00-04:15', '15:00', 75],
    ['Class friday 09:15-10:20', '09:15', 65],
    ['Shift 00:30-02:00 friday', '00:30', 90],
    ['Study tonight 10-12pm', '22:00', 120],
    ['Lunch noon to 1 dec 18', '12:00', 60],
    ['Study 8pm-12pm tonight', '20:00', 240],
    ['Party tonight 8pm to noon', '20:00', 960],
    ['Shift 11:30pm to 11 friday', '23:30', 690],
    ['Party 8:30 to 00:00 tonight', '20:30', 210],
    ['Shift 06:00am to 4:30 friday', '06:00', 630],
    ['Shift 5:00-17:30 friday', '05:00', 750],
    ['Study friday 10 to 2 in the afternoon', '10:00', 240],
    ['Study friday 1 to 3 in the afternoon', '13:00', 120],
    ['Study friday 5 to 8 in the evening', '17:00', 180],
  ])('%s: runs forward', (text, time, durationMinutes) => {
    const parsed = parseRule(text, now, NY);
    expect(parsed).toMatchObject({ time, durationMinutes });
    expect(parsed.refusal).toBeUndefined();
  });

  it.each([
    ['Retreat jan 8th 5pm to jan 9th 3pm', '17:00', 1320],
    ['Retreat friday 5pm to 3pm saturday', '17:00', 1320],
    ['Trip today 5pm to 3pm tomorrow', '17:00', 1320],
    ['Flight dec 20 6pm to 2pm dec 21', '18:00', 1200],
    ['Meet the 18th 5pm to the 19th 3pm', '17:00', 1320],
    ['Study 5pm to 3pm next day', '17:00', 1320],
    ['Trip dec 28th 9am to dec 30th 5pm', '09:00', 3360],
    ['Conference dec 20-22 9am-5pm', '09:00', 3360],
    ['Conference jan 5 - 7, 9am - 5pm', '09:00', 3360],
    ['Lease jan 1 9am to dec 31 5pm', '09:00', 524640],
    ['Internship june 1 9am to dec 15 5pm', '09:00', 284160],
  ])('%s: lasts more than one day', (text, time, durationMinutes) => {
    const parsed = parseRule(text, now, NY);
    expect(parsed).toMatchObject({ time, durationMinutes });
    expect(parsed.refusal).toBeUndefined();
  });

  it.each([
    'HW 31 April 5 at 3pm', 'Meeting in room 31 June 5 at 3pm', 'Homework 4/31 due friday', 'Quiz worth 2/30 friday 3pm', 'Read pages 2/29 tomorrow', 'finished hw 2/30', 'HW 2/30', 'Buy 35 mar bars friday',
  ])('%s: a number that is not a date', (text) => {
    expect(parseRule(text, now, NY).refusal).toBeUndefined();
  });

  it.each([
    ['Party midnight to 2 tonight', '2026-12-16', 120],
    ['Party midnight-2am tonight', '2026-12-16', 120],
    ['Party tonight midnight to 2am', '2026-12-16', 120],
    ['Study tonight 12 to 2am', '2026-12-16', 120],
    ['Party midnight to 2am', '2026-12-16', 120],
    ['Party midnight to 2am friday', '2026-12-18', 120],
    ['Shift friday 12am to noon', '2026-12-18', 720],
    ['Shift midnight to 12 friday', '2026-12-18', 720],
  ])('%s: starts at the midnight still to come', (text, date, durationMinutes) => {
    const parsed = parseRule(text, now, NY);
    expect(parsed).toMatchObject({ date, time: '00:00', durationMinutes });
    expect(parsed.refusal).toBeUndefined();
  });

  it.each([
    ['2026-12-16T05:05:00Z', 'Study 12:30am to 2am', '2026-12-16', '00:30'],
    ['2026-12-16T05:05:00Z', 'Study tonight 12:30am to 2am', '2026-12-16', '00:30'],
    ['2026-12-16T04:30:00Z', 'Party tonight midnight to 2am', '2026-12-16', '00:00'],
    ['2026-12-15T14:00:00Z', 'Study noon to midnight', '2026-12-15', '12:00'],
    ['2026-12-15T14:00:00Z', 'Party 9:00 - midnight', '2026-12-15', '21:00'],
    ['2026-12-15T20:00:00Z', 'Study 8:30 to noon', '2026-12-16', '08:30'],
    ['2026-12-15T20:00:00Z', 'Study 9 to 5pm', '2026-12-16', '09:00'],
    ['2026-12-15T20:00:00Z', 'Lunch 11:30-1pm', '2026-12-16', '11:30'],
    ['2026-12-15T14:00:00Z', 'Lunch 11:30-1pm', '2026-12-15', '11:30'],
    ['2026-12-15T20:00:00Z', 'Study tonight 1-3am', '2026-12-16', '01:00'],
    ['2026-12-15T20:00:00Z', 'Study today 12am to 6pm', '2026-12-15', '00:00'],
    ['2026-12-15T20:00:00Z', 'Sale today 00:00-23:59', '2026-12-15', '00:00'],
    ['2026-12-15T20:00:00Z', 'Sale the 15th 12am to 11pm', '2026-12-15', '00:00'],
  ])('said at %s, %s: keeps the day it names', (at, text, date, time) => {
    const parsed = parseRule(text, new Date(at), NY);
    expect(parsed).toMatchObject({ date, time });
    expect(parsed.refusal).toBeUndefined();
  });

  it.each([
    ['HW 3 - midnight friday', '00:00'],
    ['Pset 4 - midnight friday', '00:00'],
    ['Quiz 3 - noon friday', '12:00'],
    ['Exam 1 - noon tomorrow', '12:00'],
    ['Session 2 - noon concert friday', '12:00'],
    ['Week 5 - noon yoga friday', '12:00'],
  ])('%s: a numbered item at noon or midnight, not a range', (text, time) => {
    const parsed = parseRule(text, now, NY);
    expect(parsed).toMatchObject({ time, durationMinutes: null });
    expect(parsed.refusal).toBeUndefined();
  });

  it('a done sentence with a backwards time is still about the item at its start', () => {
    const parsed = parseRule('cancel gym from 5pm to 3pm tomorrow', now, NY);
    expect(parsed).toMatchObject({ intent: 'done', date: '2026-12-16', time: '17:00' });
    expect(parsed.refusal).toBeUndefined();
  });

  it('leaves date and time empty when not given', () => {
    expect(parseRule('Barkada practice', now, NY)).toEqual({
      intent: 'add', title: 'Barkada practice', kind: 'event', date: null, time: null, durationMinutes: null, location: null,
    });
  });

  it('detects coursework kinds', () => {
    expect(parseRule('Physics midterm Jan 13 6pm', now, NY)).toMatchObject({ kind: 'exam', date: '2027-01-13', time: '18:00' });
    expect(parseRule('Linear algebra homework due Friday', now, NY)).toMatchObject({ kind: 'assignment', date: '2026-12-18', time: null });
  });

  it('reads "test" as an exam and drops an "I have a" lead-in', () => {
    expect(parseRule('I have a diff eq test on friday', now, NY)).toMatchObject({ intent: 'add', title: 'Diff eq test', kind: 'exam', date: '2026-12-18', time: null });
  });

  it('leaves the time empty for coursework due "night" or "tonight"', () => {
    expect(parseRule('Statics homework due thursday night', now, NY)).toMatchObject({ kind: 'assignment', date: '2026-12-17', time: null });
    expect(parseRule('Statics homework due tonight', now, NY)).toMatchObject({ kind: 'assignment', date: '2026-12-15', time: null });
  });

  it('reads cancellations and finished work as done', () => {
    // Past tense: the Monday just gone.
    expect(parseRule('diff eq class was canceled on monday', now, NY)).toMatchObject({ intent: 'done', title: 'Diff eq class', kind: 'event', date: '2026-12-14' });
    expect(parseRule('I finished my statics homework', now, NY)).toMatchObject({ intent: 'done', title: 'Statics homework', kind: 'assignment', date: null });
    expect(parseRule('No diff eq class tomorrow', now, NY)).toMatchObject({ intent: 'done', title: 'Diff eq class', date: '2026-12-16' });
    expect(parseRule('engw 1111 portfolio project done', now, NY)).toMatchObject({ intent: 'done', title: 'Engw 1111 portfolio project', kind: 'project' });
  });

  it('reads every way of saying cancel or done, typos included', () => {
    const done = [
      'cancel my diff eq class for december 7th', 'cancle diff eq monday', 'diff eq cancelled', 'canceld statics', 'canel physics friday',
      'cancel/mark as done my design problem 4 statics hw this friday', 'mark lin alg hw done', 'mark statics hw complete', 'mark as complete the essay',
      'no OOD lecture tomorrow', 'no barkada practice tonight', 'skip linear algebra thursday', 'skipping physics lab', "I don't have physics class tomorrow",
      'physics class is off today', 'check off design problem 4', 'crossed off the reflection essay', 'did my statics homework', 'statics hw submitted',
      'turned in the portfolio', 'physics lecture not happening', "lin alg doesn't meet monday",
    ];
    for (const text of done) expect(isDoneSentence(text), text).toBe(true);
    const add = [
      'Generate club meeting tomorrow', 'Cancer research talk friday 3pm', "Mark's birthday party saturday", 'Statics homework due friday', 'Canal walk sunday',
      'No-show fee call', 'Physics midterm Jan 13', 'Study session without laptop before lab', 'Lunch with Mark tomorrow noon', 'Marketing club meeting thursday 6pm',
    ];
    for (const text of add) expect(isDoneSentence(text), text).toBe(false);
  });

  it('tells strong done cues from weak ones that also start event names', () => {
    expect(doneCue('cancel statics friday')).toBe('strong');
    expect(doneCue('no diff eq class monday')).toBe('strong');
    expect(doneCue('skip statics this friday')).toBe('weak');
    expect(doneCue('Skip day party saturday')).toBe('weak');
    expect(doneCue('no barkada this saturday')).toBe('weak');
    expect(doneCue('Dinner tomorrow')).toBeNull();
  });

  it('a weak cue that found nothing becomes an add only when it reads like one', () => {
    const fri = new Date('2026-12-18T15:00:00Z');
    expect(doneFallback('Skip day party saturday', fri, NY)).toMatchObject({ intent: 'add', title: 'Skip day party', date: '2026-12-19' });
    expect(doneFallback('No Shave November kickoff friday 6pm', fri, NY)).toMatchObject({ intent: 'add' });
    expect(doneFallback('no gym tomorrow', fri, NY)).toBeNull();
    expect(doneFallback('cancel gym tomorrow', fri, NY)).toBeNull(); // strong cue: Couldn't find stands
  });

  it('"turned in"/"handed in" are not a location, and "as done" never leaks into the title', () => {
    expect(parseRule('turned in my statics design problem 4', now, NY)).toMatchObject({ intent: 'done', title: 'Statics design problem 4', location: null });
    expect(parseRule('handed in lab report 3', now, NY)).toMatchObject({ intent: 'done', title: 'Lab report 3', location: null });
    expect(parseRule('mark midterm 2 as done', now, NY)).toMatchObject({ intent: 'done', title: 'Midterm 2', kind: 'exam' });
    expect(parseRule('mark midterm as done', now, NY)).toMatchObject({ title: 'Midterm' });
  });

  it('reads a bare day of the month ("on the 7th") and keeps it out of the title', () => {
    const thu = new Date('2026-12-18T02:30:00Z'); // Thu Dec 17, 9:30pm in New York
    expect(parseRule('diff eq was canceled on the 7th', thu, NY)).toMatchObject({ intent: 'done', title: 'Diff eq', date: '2026-12-07' });
    expect(parseRule('cancel physics on the 14th', thu, NY)).toMatchObject({ title: 'Physics', date: '2026-12-14' });
    // An add means the next one.
    expect(parseRule('party on the 7th 8pm', thu, NY)).toMatchObject({ intent: 'add', title: 'Party', date: '2027-01-07', time: '20:00' });
    expect(parseRule('Statics homework due the 21st', thu, NY)).toMatchObject({ kind: 'assignment', date: '2026-12-21' });
  });

  it('strips the done words and stray separators from the title', () => {
    expect(parseRule('cancel/mark as done my design problem 4 statics hw this friday', now, NY)).toMatchObject({ intent: 'done', title: 'Design problem 4 statics hw', kind: 'assignment', date: '2026-12-18' });
    expect(parseRule('mark lin alg hw done', now, NY)).toMatchObject({ intent: 'done', title: 'Lin alg hw', kind: 'assignment', date: null });
    expect(parseRule('cancel my differnetial equations calss on monday', now, NY)).toMatchObject({ title: 'Differnetial equations calss', date: '2026-12-21' });
    expect(parseRule('no OOD lecture tomorrow', now, NY)).toMatchObject({ title: 'OOD lecture', date: '2026-12-16' });
    expect(parseRule('lin alg homwork done', now, NY)).toMatchObject({ kind: 'assignment' });
  });

  it('a done date said without a year is the nearest one, even in the past', () => {
    const fri = new Date('2026-12-18T15:00:00Z');
    expect(parseRule('cancel my diff eq class for december 7th', fri, NY)).toMatchObject({ intent: 'done', title: 'Diff eq class', date: '2026-12-07' });
    // An add still looks forward.
    expect(parseRule('Diff eq review december 7th', fri, NY)).toMatchObject({ intent: 'add', date: '2027-12-07' });
  });

  it('flags empty, filler and keyboard-mash input as unclear, keeps short real names', () => {
    for (const text of ['?!', 'um', 'uh okay so like', 'ab', 'add', 'asdf qwer zxcv', 'hjkl']) expect(parseRule(text, now, NY).intent).toBe('unclear');
    expect(parseRule('Dentist', now, NY).intent).toBe('add');
    expect(parseRule('Barkada practice', now, NY).intent).toBe('add');
  });
});

describe('dateReadings', () => {
  const fri = new Date('2026-12-18T15:00:00Z'); // Fri Dec 18
  it('a bare weekday: the coming one, then the one just gone (reversed in the past tense)', () => {
    expect(dateReadings('cancel diff eq monday', fri, NY)).toEqual(['2026-12-21', '2026-12-14']);
    expect(dateReadings('diff eq was canceled monday', fri, NY)).toEqual(['2026-12-14', '2026-12-21']);
    expect(dateReadings('cancel statics friday', fri, NY)).toEqual(['2026-12-18', '2026-12-11', '2026-12-25']);
    expect(dateReadings('statics hw this friday', fri, NY)).toEqual(['2026-12-18', '2026-12-11']);
  });
  it('a month and day: nearest first, past or future', () => {
    expect(dateReadings('cancel diff eq december 7th', fri, NY)).toEqual(['2026-12-07', '2027-12-07']);
    expect(dateReadings('cancel diff eq 1/4', fri, NY)).toEqual(['2027-01-04', '2026-01-04']);
  });
  it('a bare day of the month: nearest first, then the next nearest', () => {
    expect(dateReadings('diff eq was canceled on the 7th', fri, NY)).toEqual(['2026-12-07', '2027-01-07']);
    expect(dateReadings('cancel physics on the 30th', fri, NY)).toEqual(['2026-12-30', '2026-11-30']);
  });
  it('one reading for anything else; "last monday" stays in the past', () => {
    expect(dateReadings('no class tomorrow', fri, NY)).toEqual(['2026-12-19']);
    expect(dateReadings('canceled last monday', fri, NY)).toEqual(['2026-12-14']);
    expect(dateReadings('next monday', fri, NY)).toEqual(['2026-12-21']);
    expect(dateReadings('mark lin alg hw done', fri, NY)).toEqual([]);
  });
});

describe('spelling fixes stay out of titles', () => {
  it('reads turned/handed in slips, never lengthens a word into a done verb', () => {
    expect(normalizeWords('turnd in hw, handd in lab')).toBe('turned in hw, handed in lab');
    expect(normalizeWords('Completely Kids, completion party, tuned up')).toBe('Completely Kids, completion party, tuned up');
    expect(parseRule('turnd in statics hw 4', now, NY)).toMatchObject({ intent: 'done', title: 'Statics hw 4' });
  });
  it('knows a done sentence that names nothing', () => {
    expect(isEmptyDoneTitle('Cancel')).toBe(true);
    expect(isEmptyDoneTitle('Mark as done')).toBe(true);
    expect(isEmptyDoneTitle('Everything')).toBe(false);
  });
  it('a weak cue starting a capitalized name with a clock time is an add', () => {
    expect(parseRule('No Frills cooking club thu 6pm', now, NY)).toMatchObject({ intent: 'add', title: 'No Frills cooking club', time: '18:00' });
    expect(parseRule('no frills cooking club thu', now, NY).intent).toBe('done');
  });
});

describe('slang and dictation', () => {
  it.each(['tmrw', 'tmr', 'tmw', 'tmrow', '2moro', '2morrow', '2mrw', 'tomoro', 'tomorow', 'tommorow', 'tommorrow'])('reads "%s" as tomorrow', (word) => {
    expect(parseRule(`dentist ${word} 3pm`, now, NY)).toMatchObject({ title: 'Dentist', date: '2026-12-16', time: '15:00' });
  });
  it('reads 2day, tonite, nxt, wk and wknd', () => {
    expect(parseRule('dentist 2day 3pm', now, NY)).toMatchObject({ title: 'Dentist', date: '2026-12-15', time: '15:00' });
    expect(parseRule('Movie tonite 8pm', now, NY)).toMatchObject({ title: 'Movie', date: '2026-12-15', time: '20:00' });
    expect(parseRule('dentist nxt fri 3pm', now, NY)).toEqual(parseRule('dentist next fri 3pm', now, NY));
    expect(normalizeWords('tdy 2night tn nxt wk wknd')).toBe('today tonight tonight next week weekend');
    expect(normalizeWords('Nashville TN, 7pm 2nd')).toBe('Nashville TN, 7pm 2nd');
  });
  it('keeps the typed words in a title', () => {
    expect(parseRule('Wk 3 recap friday', now, NY).title).toBe('Wk 3 recap');
  });
  it('reads a dictated "can sell" as cancel, not a sale', () => {
    expect(parseRule('can sell my diff eq class tomorrow', now, NY)).toMatchObject({ intent: 'done', title: 'Diff eq class', date: '2026-12-16' });
    expect(parseRule('can cell class tmrw', now, NY)).toMatchObject({ intent: 'done', title: 'Class', date: '2026-12-16' });
    expect(parseRule('I can sell my bike friday', now, NY)).toMatchObject({ intent: 'add', date: '2026-12-18' });
    expect(parseRule('can sell textbooks friday', now, NY).intent).toBe('add');
  });
  it('drops all/every/whole/entire from a done title and knows "clases"', () => {
    expect(parseRule('cancel all my diff eq classes', now, NY)).toMatchObject({ title: 'Diff eq classes' });
    expect(parseRule('cancel every entire whole diff eq lecture', now, NY)).toMatchObject({ title: 'Diff eq lecture' });
    expect(parseRule('no diff eq clases tomorrow', now, NY)).toMatchObject({ intent: 'done', title: 'Diff eq clases' });
    expect(isDoneSentence('diff eq clases off')).toBe(true);
  });
});
