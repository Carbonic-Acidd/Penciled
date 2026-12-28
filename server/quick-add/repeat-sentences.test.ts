import { describe, expect, it, vi } from 'vitest';
import type { PlanAction, QuickAddPlan } from '../../shared/quick-add.js';
import { eventOccurrences } from '../../shared/recurrence.js';
import { utcToZoned, zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import type { SnapClass, Snapshot } from './context.js';
import { parseRequests } from './parser.js';
import { holdDayLists, readRepeat } from './repeat.js';
import { planRuleRequest, resolveAction } from './resolve.js';

vi.mock('../gemini.js', () => ({ geminiEnabled: () => false, geminiJson: async () => null }));

const tz = 'America/New_York';
const END = '2027-04-28';
const deq: SnapClass = {
  ref: 'c1', id: 'deq', name: 'MATH 2341 Differential Equations', color: null, start_date: '2027-01-11', end_date: END,
  patterns: [{ kind: 'meeting', weekdays: [1, 3, 5], start_time: '11:45', end_time: '12:50' }],
};
const snapAt = (date: string, time: string, more: Partial<Snapshot> = {}): Snapshot => ({
  tz, today: date, now: zonedToUtc(date, time, tz), semester: { start_date: '2027-01-11', end_date: END },
  classes: [deq], allClasses: [deq], coursework: [], events: [], completions: [], saved: [], past: [], ...more,
});
const tuesday = snapAt('2027-01-12', '10:15');
const LETTERS = 'SMTWRFU';

const plansFor = (said: string, snap = tuesday) => parseRequests(said, snap.now, snap.tz, snap.classes).flatMap((r) => planRuleRequest(r, snap, true));
const line = (plan: QuickAddPlan) => {
  if (plan.action !== 'add') return plan.action;
  const { title, date, time, repeat } = plan;
  return `${title} | ${date} ${time} | ${repeat ? `${repeat.weekdays.map((d) => LETTERS[d]).join('')} until ${repeat.until}` : 'once'}`;
};
const read = (said: string, snap = tuesday) => {
  try {
    return plansFor(said, snap).map(line).join(' + ');
  } catch (e) {
    if (e instanceof HttpError) return e.message;
    throw e;
  }
};

describe('a repeating plan becomes one weekly event', () => {
  it.each([
    ['gym every monday 7am', `Gym | 2027-01-18 07:00 | M until ${END}`],
    ['Gym Every Monday At 7am', `Gym | 2027-01-18 07:00 | M until ${END}`],
    ['7am gym every monday', `Gym | 2027-01-18 07:00 | M until ${END}`],
    ['every mon and fri gym 7am', `Gym | 2027-01-15 07:00 | MF until ${END}`],
    ['gym mwf 7am', `Gym | 2027-01-13 07:00 | MWF until ${END}`],
    ['gym MWF 7-8am', `Gym | 2027-01-13 07:00 | MWF until ${END}`],
    ['gym mwf 7', `Gym | 2027-01-13 07:00 | MWF until ${END}`],
    ['gym mwf', `Gym | 2027-01-13 11:00 | MWF until ${END}`],
    ['gym every mon, wed and fri 7am', `Gym | 2027-01-13 07:00 | MWF until ${END}`],
    ['gym every mon-wed-fri 7am', `Gym | 2027-01-13 07:00 | MWF until ${END}`],
    ['gym mon/wed/fri 7am', `Gym | 2027-01-13 07:00 | MWF until ${END}`],
    ['physics lab TR 1:30-3pm', `Physics lab | 2027-01-12 13:30 | TR until ${END}`],
    ['study TTh 4pm', `Study | 2027-01-12 16:00 | TR until ${END}`],
    ['study TuTh 4pm', `Study | 2027-01-12 16:00 | TR until ${END}`],
    ['lab T/Th 1-3', `Lab | 2027-01-12 13:00 | TR until ${END}`],
    ['work M-F 9-5', `Work | 2027-01-13 09:00 | MTWRF until ${END}`],
    ['work every mon-fri 9 to 5pm', `Work | 2027-01-13 09:00 | MTWRF until ${END}`],
    ['work every monday through friday 9am-5pm', `Work | 2027-01-13 09:00 | MTWRF until ${END}`],
    ['yoga tuesdays and thursdays 6pm', `Yoga | 2027-01-12 18:00 | TR until ${END}`],
    ['office hours mondays, wednesdays 2pm', `Office hours | 2027-01-13 14:00 | MW until ${END}`],
    ['yoga wendsdays 6pm', `Yoga | 2027-01-13 18:00 | W until ${END}`],
    ['yoga every tues & thurs 6pm at marino', `Yoga | 2027-01-12 18:00 | TR until ${END}`],
    ['yoga tue and thu 6pm every week', `Yoga | 2027-01-12 18:00 | TR until ${END}`],
    ['gym twice a week on tue and thu 7am', `Gym | 2027-01-14 07:00 | TR until ${END}`],
    ['club weekly on thursdays 8pm', `Club | 2027-01-14 20:00 | R until ${END}`],
    ['lunch with sam tomorrow noon every week', `Lunch with sam | 2027-01-13 12:00 | W until ${END}`],
    ['standup every weekday 9am', `Standup | 2027-01-13 09:00 | MTWRF until ${END}`],
    ['gym every weekday except friday 7am', `Gym | 2027-01-13 07:00 | MTWR until ${END}`],
    ['work weekends 10am', `Work | 2027-01-16 10:00 | SU until ${END}`],
    ['brunch every weekend 11am', `Brunch | 2027-01-16 11:00 | SU until ${END}`],
    ['take meds every day at 8am', `Take meds | 2027-01-13 08:00 | SMTWRFU until ${END}`],
    ['take meds and vitamins daily at 8am', `Take meds and vitamins | 2027-01-13 08:00 | SMTWRFU until ${END}`],
    ['gym everyday 7am', `Gym | 2027-01-13 07:00 | SMTWRFU until ${END}`],
    ['trash every sunday night', `Trash | 2027-01-17 20:00 | S until ${END}`],
    ['bible study wednesday nights 8pm', `Bible study | 2027-01-13 20:00 | W until ${END}`],
    ['date night friday nights', `Date night | 2027-01-15 20:00 | F until ${END}`],
    ['poker every friday night at 9', `Poker | 2027-01-15 21:00 | F until ${END}`],
    ['run every morning at 6', `Run | 2027-01-13 06:00 | SMTWRFU until ${END}`],
    ['friday night dinner every friday 7pm', `Friday night dinner | 2027-01-15 19:00 | F until ${END}`],
    ['SAT prep mondays 4pm', `SAT prep | 2027-01-18 16:00 | M until ${END}`],
    ['pt every monday 5pm', `Pt | 2027-01-18 17:00 | M until ${END}`],
    ['dinner with mom and dad every sunday 6pm', `Dinner with mom and dad | 2027-01-17 18:00 | S until ${END}`],
  ])('%s', (said, expected) => expect(read(said)).toBe(expected));

  it('keeps the place and the length', () => {
    expect(plansFor('yoga every tues & thurs 6pm at marino')).toMatchObject([{ location: 'marino', durationMinutes: 60 }]);
    expect(plansFor('soccer every fri 5-6:30pm at the field until 5/1')).toMatchObject([{ location: 'the field', durationMinutes: 90 }]);
    expect(plansFor('piano every monday at 4pm for an hour for 8 weeks')).toMatchObject([{ durationMinutes: 60, repeat: { until: '2027-03-14' } }]);
  });

  it('stays one event when other things are asked for too', () => {
    expect(read('gym every mon and wed 7am and yoga tuesday 6pm')).toBe(`Gym | 2027-01-13 07:00 | MW until ${END} + Yoga | 2027-01-12 18:00 | once`);
    expect(read('yoga tuesdays, thursdays 6pm and dinner fri 7pm')).toBe(`Yoga | 2027-01-12 18:00 | TR until ${END} + Dinner | 2027-01-15 19:00 | once`);
    expect(read('gym every weekday 7am, dentist tuesday 3pm')).toBe(`Gym | 2027-01-13 07:00 | MTWRF until ${END} + Dentist | 2027-01-12 15:00 | once`);
  });
});

describe('when a repeat starts and ends', () => {
  it.each([
    ['gym every mon wed fri at 7am until may', 'Gym | 2027-01-13 07:00 | MWF until 2027-04-30'],
    ['gym mwf 7 until may', 'Gym | 2027-01-13 07:00 | MWF until 2027-04-30'],
    ['gym mondays 7am through march', 'Gym | 2027-01-18 07:00 | M until 2027-03-31'],
    ['gym mondays 7am until the end of march', 'Gym | 2027-01-18 07:00 | M until 2027-03-31'],
    ['gym mondays 7am till march 15', 'Gym | 2027-01-18 07:00 | M until 2027-03-15'],
    ['gym mondays 7am thru 5/1', 'Gym | 2027-01-18 07:00 | M until 2027-05-01'],
    ['gym mondays 7am - may 1', 'Gym | 2027-01-18 07:00 | M until 2027-05-01'],
    ['gym mondays 7am until the 1st', 'Gym | 2027-01-18 07:00 | M until 2027-02-01'],
    ['gym mondays 7am until next month', 'Gym | 2027-01-18 07:00 | M until 2027-01-31'],
    ['gym mwf 7am till the semester ends', `Gym | 2027-01-13 07:00 | MWF until ${END}`],
    ['gym mondays 7am until the end of the semester', `Gym | 2027-01-18 07:00 | M until ${END}`],
    ['gym mondays 7am until finals', `Gym | 2027-01-18 07:00 | M until ${END}`],
    ['gym every monday 7am all semester', `Gym | 2027-01-18 07:00 | M until ${END}`],
    ['gym every monday 7am for 6 weeks', 'Gym | 2027-01-18 07:00 | M until 2027-02-28'],
    ['gym every monday 7am for the next month', 'Gym | 2027-01-18 07:00 | M until 2027-02-17'],
    ['antibiotics every day at 8am for 10 days', 'Antibiotics | 2027-01-13 08:00 | SMTWRFU until 2027-01-22'],
    ['gym every monday 7am starting next week', `Gym | 2027-01-18 07:00 | M until ${END}`],
    ['gym every monday 7am starting feb 1', `Gym | 2027-02-01 07:00 | M until ${END}`],
    ['gym mondays 7am starting jan 4', `Gym | 2027-01-18 07:00 | M until ${END}`],
    ['gym every monday 7am from jan 20 to mar 3', 'Gym | 2027-01-25 07:00 | M until 2027-03-03'],
    ['gym every monday 7am between jan 20 and mar 3', 'Gym | 2027-01-25 07:00 | M until 2027-03-03'],
    ['gym every monday jan 20 - mar 3 7am', 'Gym | 2027-01-25 07:00 | M until 2027-03-03'],
    ['gym every monday 7am from feb to april', 'Gym | 2027-02-01 07:00 | M until 2027-04-30'],
    ['gym every monday in february 7am', 'Gym | 2027-02-01 07:00 | M until 2027-02-28'],
    ['gym every day 8am this week', 'Gym | 2027-01-13 08:00 | SMTWRFU until 2027-01-16'],
    ['gym every day next week 8am', 'Gym | 2027-01-17 08:00 | SMTWRFU until 2027-01-23'],
  ])('%s', (said, expected) => expect(read(said)).toBe(expected));

  it('starts today only while the time is still ahead', () => {
    expect(read('gym every tuesday 11am')).toContain('2027-01-12 11:00');
    expect(read('gym every tuesday 9am')).toContain('2027-01-19 09:00');
    expect(read('gym every tuesday starting today 9am')).toContain('2027-01-19 09:00');
    expect(read('gym every day', snapAt('2027-01-12', '23:20'))).toContain('2027-01-13 00:00');
  });

  it('runs 120 days without a semester', () => {
    expect(read('gym every monday 7am', { ...tuesday, semester: null })).toContain('M until 2027-05-18');
  });

  it('stays at 7am across the March clock change', () => {
    const snap = snapAt('2027-03-12', '10:00');
    const [plan] = plansFor('gym every sunday and monday 7am until march 22', snap);
    if (plan.action !== 'add' || !plan.repeat) throw new Error('not a repeat');
    const event = { id: 'x', starts_at: plan.startsAt, duration_minutes: 60, repeat: 'weekly', weekdays: plan.repeat.weekdays, repeat_until: plan.repeat.until };
    const seen = eventOccurrences(event, '2027-03-01', '2027-04-30', tz).map((o) => utcToZoned(o.startsAt, tz)).map(({ date, time }) => ({ date, time }));
    expect(seen).toEqual(['2027-03-14', '2027-03-15', '2027-03-21', '2027-03-22'].map((date) => ({ date, time: '07:00' })));
  });
});

describe('sentences that stay one-time adds', () => {
  it.each([
    ['MF DOOM show fri 8pm', 'MF DOOM show | 2027-01-15 20:00 | once'],
    ['T swift concert sat 8pm', 'T swift concert | 2027-01-16 20:00 | once'],
    ['Every Time I Die show friday 8pm', 'Every Time I Die show | 2027-01-15 20:00 | once'],
    ['Everyday Astronaut meetup sat 2pm', 'Everyday Astronaut meetup | 2027-01-16 14:00 | once'],
    ['Every Day is Halloween show fri 9pm', 'Every Day is Halloween show | 2027-01-15 21:00 | once'],
    ['Weekly Dig party fri 9pm', 'Weekly Dig party | 2027-01-15 21:00 | once'],
    ['Daily News interview thu 3pm', 'Daily News interview | 2027-01-14 15:00 | once'],
    ['the daily meeting thu 3pm', 'The daily meeting | 2027-01-14 15:00 | once'],
    ['weekly planner pickup thu 3pm', 'Weekly planner pickup | 2027-01-14 15:00 | once'],
    ['monthly budget meeting fri 3pm', 'Monthly budget meeting | 2027-01-15 15:00 | once'],
    ['monthly all-hands fri 3pm', 'Monthly all-hands | 2027-01-15 15:00 | once'],
    ['every minute counts 5k sat 9am', 'Every minute counts 5k | 2027-01-16 09:00 | once'],
    ['annual dinner sat 7pm', 'Annual dinner | 2027-01-16 19:00 | once'],
    ['sundays best concert sat 7pm', 'Sundays best concert | 2027-01-16 19:00 | once'],
    ['MWF party sat 8pm', 'MWF party | 2027-01-16 20:00 | once'],
    ['call MW about rent 3pm', 'Call MW about rent | 2027-01-12 15:00 | once'],
    ['TR 7pm', 'TR | 2027-01-12 19:00 | once'],
    ['wtf party fri 8pm', 'Wtf party | 2027-01-15 20:00 | once'],
    ['Each Other book club thu 7pm', 'Each Other book club | 2027-01-14 19:00 | once'],
    ['dentist mon jan 25 3pm', 'Dentist | 2027-01-25 15:00 | once'],
    ['yoga tue 6pm and thu 7pm', 'Yoga | 2027-01-12 18:00 | once + Yoga | 2027-01-14 19:00 | once'],
  ])('%s', (said, expected) => expect(read(said)).toBe(expected));

  it.each([
    'Friday Night Lights sat 8pm', 'TGI Fridays with sam thu 7pm', 'lunch at tgi fridays 7pm', 'Ruby Tuesdays dinner fri 6pm', 'Sunday brunch 11am',
    'Black Friday shopping nov 27', 'Tuesdays with Morrie book club thu 7pm', 'ski lessons mon-fri 9am', 'gym monday and wednesday 7am', 'beach trip sat/sun',
  ])('%s', (said) => expect(read(said)).toMatch(/\| once$/));

  it.each(['cancel gym every monday', 'delete gym every monday', 'finished gym every monday'])('leaves “%s” alone', (said) => {
    expect(read(said)).toMatch(/^Couldn’t find Gym to (?:mark done|delete)\.$/);
  });
});

const ONLY_WEEKLY = 'Penciled can only repeat things every week, so nothing was added.';
const TOO_RARE = [
  'piano every other tuesday 4pm', 'piano every other week on tuesday 4pm', 'piano every 2 weeks tue 4pm', 'piano biweekly tuesday 4pm',
  'gym every other day 7am', 'water plants every 3 days', 'meds every 8 hours', 'rent every month', 'rent monthly on the 1st', 'rent on the 1st of every month',
  'book club first monday of every month 7pm', 'call grandma every second sunday 3pm', 'mom’s birthday every year', 'cleaning alternate mondays 4pm',
];

describe('repeats the calendar cannot keep', () => {
  it.each(TOO_RARE)('%s', (said) => expect(read(said)).toBe(ONLY_WEEKLY));

  it('says what is missing instead of guessing', () => {
    expect(read('gym twice a week 7am')).toBe('Say which days it repeats on, so nothing was added.');
    expect(read('gym every mon at 7am and wed at 8am')).toMatch(/^That repeats at two different times, so nothing was added/);
    expect(read('walk dog 7am and 6pm every day')).toMatch(/^That repeats at two different times, so nothing was added/);
    expect(read('gym every mon 7am until spring break')).toMatch(/^Couldn’t tell those dates, so nothing was added/);
    expect(read('gym every mon 7am until feb 30')).toBe('There’s no February 30, so nothing was added.');
    expect(read('gym every mon 7am until jan 5')).toBe('That repeat ends before it starts, so nothing was added.');
    expect(read('gym every mon 7am except feb 1')).toMatch(/^Penciled can’t leave out a date yet, so nothing was added/);
    expect(read('every monday 7am')).toMatch(/^Didn’t catch that/);
  });
});

describe('the same with Gemini', () => {
  const answer = (action: PlanAction, input = action.said ?? '') => {
    try {
      return resolveAction(action, tuesday, input).map(line).join(' + ');
    } catch (e) {
      if (e instanceof HttpError) return e.message;
      throw e;
    }
  };

  it.each(TOO_RARE)('refuses “%s” whatever Gemini made of it', (said) => {
    expect(answer({ op: 'add_event', said, title: 'Thing', date: '2027-01-19', time: '16:00', repeatWeekdays: [2] })).toBe(ONLY_WEEKLY);
    expect(answer({ op: 'add_event', said, title: 'Thing', date: '2027-01-19', time: '16:00' })).toBe(ONLY_WEEKLY);
    expect(answer({ op: 'unclear', said })).toBe(ONLY_WEEKLY);
  });

  it('keeps the plan beside something that is every other week', () => {
    const gym: PlanAction = { op: 'add_event', said: 'add gym mondays 7am', title: 'Gym', date: '2027-01-18', time: '07:00', repeatWeekdays: [1], repeatUntil: '2027-03-01' };
    expect(answer(gym, 'cancel my every other week therapy and add gym mondays 7am')).toBe('Gym | 2027-01-18 07:00 | M until 2027-03-01');
  });

  it('starts next week when today’s time has passed', () => {
    const gym: PlanAction = { op: 'add_event', said: 'gym every tuesday 9am', title: 'Gym', date: '2027-01-12', repeatWeekdays: [2], repeatUntil: '2027-03-01' };
    expect(answer({ ...gym, time: '09:00' })).toBe('Gym | 2027-01-19 09:00 | T until 2027-03-01');
    expect(answer({ ...gym, time: '11:00' })).toBe('Gym | 2027-01-12 11:00 | T until 2027-03-01');
  });

  it.each([
    ['diff eq quiz every friday 9am', `Diff eq quiz | 2027-01-15 09:00 | F until ${END}`],
    ['diff eq quiz every friday', `Diff eq quiz | 2027-01-15 11:45 | F until ${END}`],
    ['diff eq hw due every friday', `Diff eq hw | 2027-01-15 23:00 | F until ${END}`],
  ])('adds “%s” as a weekly event', (said, expected) => expect(read(said)).toBe(expected));

  it('adds coursework weekly only when Gemini says it repeats, with everything Gemini read', () => {
    const quiz: PlanAction = { op: 'add_coursework', said: 'diff eq quiz every friday until march 5', title: 'Diff Eq quiz', kind: 'quiz', classId: 'deq', date: '2027-01-15', notes: ['Bring a pencil'], color: '#123456' };
    expect(resolveAction({ ...quiz, repeatWeekdays: [5], repeatUntil: '2027-03-05' }, tuesday, quiz.said ?? '')).toMatchObject([
      { type: 'event', title: 'Diff Eq quiz', time: '11:45', repeat: { weekdays: [5], until: '2027-03-05' }, notes: expect.stringContaining('Bring a pencil'), color: '#123456' },
    ]);
    expect(resolveAction({ ...quiz, said: 'diff eq reading at MSU 7pm', kind: 'assignment', time: '19:00' }, tuesday, 'diff eq reading at MSU 7pm')).toMatchObject([{ type: 'coursework', date: '2027-01-15' }]);
  });
});

describe('what a review found', () => {
  it.each([
    'game at MSU 7pm', 'football game vs FSU 3pm', 'Be at TSA 5am', 'meeting with my TF at 4pm', 'exam 9am MTH 215', 'finish MTH 5pm', 'call WF 9am', 'dinner at TR 7pm',
    'meeting w/ TF 3pm', 'MR 3pm mri scan', 'study at 3pm MTH 101', 'trip next fri/sat 5pm', 'hackathon fri/sat/sun 5pm', 'conference thu/fri 9am-5pm', 'midterm tue/thu 9am',
    'move gym to tuesdays 5pm', 'skip gym mondays', 'every first year student mixer fri 5pm', 'run every quarter mile sat 8am', 'biweekly timesheet due fri 5pm', 'Taking Back Sundays 8pm',
    'gym next 6 mondays 7am', 'two fridays from now dentist 3pm', 'Fridays for Future march 3pm', 'office hours with prof sun mondays 2pm', 'the sundays concert 8pm', 'first fridays art walk 6pm', 'weekly team meeting thu 3pm',
  ])('adds “%s” once', (said) => expect(read(said)).toMatch(/\| once$/));

  it.each([
    ['gym mondays 7am through next week', 'Gym | 2027-01-18 07:00 | M until 2027-01-23'],
    ['gym mondays 7am through next month', 'Gym | 2027-01-18 07:00 | M until 2027-02-28'],
    ['gym mondays 7am until dec 31', 'Gym | 2027-01-18 07:00 | M until 2027-12-31'],
    ['gym mondays 7am until may 1 2030', 'Gym | 2027-01-18 07:00 | M until 2028-01-13'],
    ['gym every monday 7am 6 weeks', 'Gym | 2027-01-18 07:00 | M until 2027-02-28'],
    ['gym every monday 7am for six more weeks', 'Gym | 2027-01-18 07:00 | M until 2027-02-28'],
    ['party every friday 9pm till late', `Party till late | 2027-01-15 21:00 | F until ${END}`],
    ['gym every monday 7am, ends march 1', 'Gym | 2027-01-18 07:00 | M until 2027-03-01'],
    ['gym mondays in january and february 7am', 'Gym | 2027-01-18 07:00 | M until 2027-02-28'],
    ['gym every day 7am from monday to friday', `Gym | 2027-01-13 07:00 | MTWRF until ${END}`],
    ['gym every day monday through friday 7am', `Gym | 2027-01-13 07:00 | MTWRF until ${END}`],
    ['gym every day m-f 7am', `Gym | 2027-01-13 07:00 | MTWRF until ${END}`],
    ['study for the sat every sunday 2pm', `Study for the sat | 2027-01-17 14:00 | S until ${END}`],
    ['lunch with mon every tue 1pm', `Lunch with mon | 2027-01-12 13:00 | T until ${END}`],
    ['SAT every saturday 9am', `SAT | 2027-01-16 09:00 | U until ${END}`],
    ['march madness every day 7pm', `March madness | 2027-01-12 19:00 | SMTWRFU until ${END}`],
  ])('%s', (said, expected) => expect(read(said)).toBe(expected));

  it.each([
    'gym mwf 7am, tth 8am', 'math mwf 9am and tth 10am', 'walk dog weekdays 7am and weekends 9am', 'gym mondays 7am and wednesdays 8am', 'gym 7am mwf and 8am tth', 'gym mwf 7am, tth 8am until may',
    'yoga every tuesday at 6pm and every thursday at 7pm', 'vitamins every morning and night',
  ])('refuses the two times in “%s”', (said) => expect(read(said)).toMatch(/^That repeats at two different times/));

  it.each(['gym every mon 7am except spring break', 'gym every mon 7am except thanksgiving', 'gym every mon 7am, skip feb 4'])('refuses the skipped day in “%s”', (said) => {
    expect(read(said)).toMatch(/^Penciled can’t leave out a date yet/);
  });

  it.each(['gym mondays 7am until i graduate', 'gym every monday 7am after feb 1', 'gym every monday 7am before mar 1'])('refuses the unclear dates in “%s”', (said) => expect(read(said)).toMatch(/^Couldn’t tell those dates/));

  it('never makes an event out of a day code', () => {
    expect(read('tth 8am')).toBe('Say what repeats, so nothing was added.');
    expect(read('dentist friday 3pm and add gym mwf 7am, tth 8am')).toMatch(/so nothing was added/);
  });

  it('asks which days for twice weekly', () => expect(read('gym twice weekly 7am')).toBe('Say which days it repeats on, so nothing was added.'));

  it.each([
    'gym mon, tue, wed, ', 'gym mondays, tuesdays, ', 'every mon and ', 'mwf ', 'mon/', 'weekly ', '7am and ', 'every other ', 'until ', 'from jan 5 to ', ' ', 'the end of ', 'except ', 'Aa ', '1, ', 'mondays nights ',
  ])('reads 4000 characters of “%s” quickly', (part) => {
    for (const end of ['', 'x', ' every monday 7am', ' mondays!']) {
      const long = part.repeat(Math.ceil(4000 / part.length)).slice(0, 4000) + end;
      const started = performance.now();
      const { held } = holdDayLists(long);
      readRepeat(held, { now: tuesday.now, tz, semesterEnd: END });
      expect(performance.now() - started).toBeLessThan(1000);
    }
  });
});
