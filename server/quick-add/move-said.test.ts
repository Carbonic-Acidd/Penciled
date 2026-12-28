import { describe, expect, it } from 'vitest';
import type { PlanAction, PlanTarget, QuickAddPlan } from '../../shared/quick-add.js';
import { zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import type { SnapClass, SnapCompletion, SnapEvent, SnapWork, Snapshot } from './context.js';
import { foldEdits } from './fold-edits.js';
import { moveSaid } from './move-said.js';
import { parseRule } from './parse-rule.js';
import { parseRequests } from './parser.js';
import { planRuleRequest, resolveAction } from './resolve.js';
import { summarizeChanges } from './summary.js';

const tz = 'America/New_York';
const at = (date: string, time: string) => zonedToUtc(date, time, tz).toISOString();
const klass = (id: string, name: string, weekdays: number[], start_time: string, end_time: string, room: string | null = null): SnapClass => ({
  ref: id, id, name, color: '#16a34a', location: 'Richards 300', start_date: '2027-01-11', end_date: '2027-04-21',
  patterns: [{ kind: 'meeting', weekdays, start_time, end_time, location: room }],
});
const classes = [
  klass('ood', 'CS 3500 Object-Oriented Design', [2, 5], '13:35', '15:15'),
  klass('deq', 'MATH 2341 Differential Equations', [1, 3, 4], '11:45', '12:50'),
  klass('phys', 'PHYS 1151 Physics for Engineering', [1, 3, 4], '09:15', '10:20', 'Snell 108'),
  klass('fund', 'CS 2510 Fundamentals of Computer Science 2', [2, 5], '09:50', '11:30'),
];
const work = (id: string, title: string, kind: string, class_id: string, due_at: string, duration_minutes: number | null = null): SnapWork => ({
  ref: id, id, title, kind, class_id, due_at, is_completed: false, duration_minutes, progress: null, details: null, source: 'manual', is_edited: false,
});
const coursework = [
  work('cap', 'Capstone project', 'project', 'ood', at('2027-01-20', '23:59')),
  work('hw4', 'HW 4', 'assignment', 'fund', at('2027-01-15', '23:59')),
  work('mid', 'Midterm 1', 'exam', 'phys', at('2027-02-04', '09:15'), 65),
  work('deqx', 'Exam 1', 'exam', 'deq', at('2027-02-03', '11:45'), 65),
];
const event = (id: string, title: string, starts_at: string, more: Partial<SnapEvent> = {}): SnapEvent => ({
  ref: id, id, title, starts_at, duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, timezone: tz, is_completed: false,
  location: null, color: null, notes: null, source: 'quick_add', is_edited: false, ...more,
});
const weekly = (weekdays: number[], more: Partial<SnapEvent> = {}) => ({ repeat: 'weekly', weekdays, repeat_until: '2027-04-30', ...more });
const events = [
  event('soccer', 'Club soccer', at('2027-01-12', '21:00'), weekly([2, 4], { duration_minutes: 90, location: 'Carter Field', color: '#ea580c', notes: 'Cleats', link: 'https://team.example' })),
  event('gym', 'Gym', at('2027-01-11', '17:00'), weekly([1, 3])),
  event('dentist', 'Dentist', at('2027-01-13', '15:00')),
  event('dinner', 'Dinner with Sam', at('2027-01-15', '19:00')),
  event('standup', 'Weekly standup', at('2027-01-13', '10:00'), weekly([3])),
];
const done = (o: Partial<SnapCompletion>): SnapCompletion => ({ id: 'k', class_id: null, event_id: null, occurrence_date: '2027-01-13', occurrence_time: null, ...o });
const make = (more: Partial<Snapshot> = {}): Snapshot => ({
  tz, today: '2027-01-12', now: new Date('2027-01-12T15:15:00Z'), semester: { start_date: '2027-01-11', end_date: '2027-04-21' },
  classes, allClasses: classes, coursework, events, completions: [], saved: [], past: [], ...more,
});

const plain = (text: string) => text.replaceAll('\u00a0', ' ');
const say = (text: string, snap = make()): QuickAddPlan[] =>
  parseRequests(text, snap.now, tz, classes).flatMap((r) => moveSaid(r.said, snap) ?? planRuleRequest(r, snap, true));
const summaries = (text: string, snap?: Snapshot) => say(text, snap).map((p) => `${p.action}: ${plain(p.summary)}`);
const refusal = (run: () => unknown) => {
  try {
    run();
  } catch (e) {
    if (e instanceof HttpError) return plain(e.message);
    throw e;
  }
  return 'no refusal';
};

describe('moving one class meeting or one week of a weekly event', () => {
  it('marks the old meeting done and adds a one-time event like it', () => {
    const [plan] = say('move physics tomorrow to 3pm');
    expect(plan).toMatchObject({
      action: 'move',
      date: '2027-01-13',
      startsAt: at('2027-01-13', '15:00'),
      occurrence: { action: 'done', type: 'class', id: 'phys', date: '2027-01-13', times: ['09:15'], startsAt: at('2027-01-13', '09:15'), perOccurrence: true },
      added: {
        action: 'add', type: 'event', title: 'PHYS 1151 Physics for Engineering', date: '2027-01-13', time: '15:00', startsAt: at('2027-01-13', '15:00'),
        durationMinutes: 65, location: 'Snell 108', color: '#16a34a', class: null,
      },
    });
    expect(say('move diff eq tomorrow to 3pm')).toMatchObject([{ added: { location: 'Richards 300' } }]);
  });

  it('keeps a weekly event’s length, place, notes, link and color', () => {
    expect(say('move club soccer to friday')).toMatchObject([{
      occurrence: { type: 'event', id: 'soccer', date: '2027-01-12', perOccurrence: true },
      added: { title: 'Club soccer', startsAt: at('2027-01-15', '21:00'), durationMinutes: 90, location: 'Carter Field', color: '#ea580c', notes: 'Cleats', link: 'https://team.example' },
    }]);
  });

  it.each([
    ['move diff eq tomorrow to 3pm', 'Moved MATH 2341 Wed 11:45am to 3–4:05pm'],
    ['Move Diff Eq tmrw to 3.', 'Moved MATH 2341 Wed 11:45am to 3–4:05pm'],
    ['can you move diff eq tomorrow to 3 pls', 'Moved MATH 2341 Wed 11:45am to 3–4:05pm'],
    ['move diff eq to 3pm', 'Moved MATH 2341 Wed 11:45am to 3–4:05pm'],
    ['move diff eq to 3-4:30pm', 'Moved MATH 2341 Wed 11:45am to 3–4:30pm'],
    ['push diff eq to friday', 'Moved MATH 2341 Wed 11:45am to Fri 11:45am–12:50pm'],
    ['push diff eq thursday to 5', 'Moved MATH 2341 Thu 11:45am to 5–6:05pm'],
    ['reschedule wednesday’s physics for friday at 2', 'Moved PHYS 1151 Wed 9:15am to Fri 2–3:05pm'],
    ['move next monday’s gym to friday', 'Moved Gym Mon 5pm to Jan 22 5–6pm'],
    ['shift my 1:35 to 4', 'Moved CS 3500 1:35pm to 4–5:40pm'],
    ['move my 2pm to 4', 'Moved CS 3500 1:35pm to 4–5:40pm'],
    ['move tomorrow’s 9am to 3', 'Moved PHYS 1151 Wed 9:15am to 3–4:05pm'],
    ['bump the 1:35 class to 5', 'Moved CS 3500 1:35pm to 5–6:40pm'],
    ['switch diff eq from wednesday to friday', 'Moved MATH 2341 Wed 11:45am to Fri 11:45am–12:50pm'],
    ['move diff eq jan 14 to jan 15', 'Moved MATH 2341 Thu 11:45am to Fri 11:45am–12:50pm'],
    ['change gym from 5 to 7', 'Moved Gym Wed 5pm to 7–8pm'],
    ['move weekly standup tomorrow to 3pm', 'Moved Weekly standup Wed 10am to 3–4pm'],
    ['move mondays gym to tuesday', 'Moved Gym Mon 5pm to Jan 19 5–6pm'],
    ['move diff eq tomorrow 3pm', 'Moved MATH 2341 Wed 11:45am to 3–4:05pm'],
    ['reschedule gym friday 2pm', 'Moved Gym Wed 5pm to Fri 2–3pm'],
    ['diff eq cancelled tomorrow and moved to friday at 3', 'Moved MATH 2341 Wed 11:45am to Fri 3–4:05pm'],
    ['diff eq is cancelled tomorrow, moved to friday at 3', 'Moved MATH 2341 Wed 11:45am to Fri 3–4:05pm'],
    ['push gym to 8', 'Moved Gym Wed 5pm to 8–9pm'],
    ['push gym back an hour', 'Moved Gym Wed 5pm to 6–7pm'],
    ['push back gym to 8', 'Moved Gym Wed 5pm to 8–9pm'],
    ['delay gym 30 minutes', 'Moved Gym Wed 5pm to 5:30–6:30pm'],
    ['move gym half an hour earlier', 'Moved Gym Wed 5pm to 4:30–5:30pm'],
    ['postpone gym by 2 days', 'Moved Gym Wed 5pm to Fri 5–6pm'],
    ['move gym to midnight', 'Moved Gym Wed 5pm to Thu 12–1am'],
    ['move gym to friday morning', 'Moved Gym Wed 5pm to Fri 9–10am'],
    ['move soccer to thursday 10pm', 'Moved Club soccer Thu 9pm to 10–11:30pm'],
    ['move soccer today to tomorrow', 'Moved Club soccer today 9pm to Wed 9–10:30pm'],
    ['diff eq got pushed to friday', 'Moved MATH 2341 Wed 11:45am to Fri 11:45am–12:50pm'],
    ['prof moved diff eq to friday ugh', 'Moved MATH 2341 Wed 11:45am to Fri 11:45am–12:50pm'],
    ['diff eq’s moving to friday', 'Moved MATH 2341 Wed 11:45am to Fri 11:45am–12:50pm'],
    ['diff eq is at 4 now instead', 'Moved MATH 2341 Wed 11:45am to 4–5:05pm'],
    ['physics is on friday instead', 'Moved PHYS 1151 Wed 9:15am to Fri 9:15–10:20am'],
    ['gym at 8 instead', 'Moved Gym Wed 5pm to 8–9pm'],
  ])('%s', (text, summary) => {
    expect(summaries(text)).toEqual([`move: ${summary}`]);
  });

  it('keeps the clock time across the daylight-saving change', () => {
    const snap = make({ today: '2027-03-11', now: new Date('2027-03-11T12:00:00Z') });
    const [plan] = say('move diff eq to monday the 15th at 2', snap);
    expect(plan.startsAt).toBe('2027-03-15T18:00:00.000Z');
    expect(say('move soccer to sunday', snap)[0].startsAt).toBe('2027-03-15T01:00:00.000Z');
  });

  it('takes the next meeting still ahead, past ones over, marked done or given to an exam', () => {
    const noon = make({ today: '2027-01-13', now: new Date('2027-01-13T18:30:00Z') });
    expect(summaries('move diff eq to friday', noon)).toEqual(['move: Moved MATH 2341 Thu 11:45am to Fri 11:45am–12:50pm']);
    const cancelled = make({ completions: [done({ class_id: 'deq', occurrence_time: '11:45:00' })] });
    expect(summaries('move diff eq to friday', cancelled)).toEqual(['move: Moved MATH 2341 Thu 11:45am to Fri 11:45am–12:50pm']);
    const examDay = make({ today: '2027-02-03', now: new Date('2027-02-03T14:00:00Z') });
    expect(summaries('move diff eq to friday', examDay)).toEqual(['move: Moved MATH 2341 Thu 11:45am to Fri 11:45am–12:50pm']);
  });

  it.each([
    ['move gym to 8am every week', 'Quick add moves one week at a time, so nothing was changed.'],
    ['move gym to 8am from now on', 'Quick add moves one week at a time, so nothing was changed.'],
    ['always move gym to 8am', 'Quick add moves one week at a time, so nothing was changed.'],
    ['move diff eq permanently to 8am', 'Quick add moves one class at a time, so nothing was changed.'],
    ['move gym to tuesdays', 'Quick add moves one week at a time, so nothing was changed.'],
    ['move diff eq friday to 3', 'MATH 2341 doesn’t meet on Fri, Jan 15, so nothing was changed.'],
    ['move gym friday to 7pm', 'Gym isn’t on Fri, Jan 15, so nothing was changed.'],
    ['move diff eq feb 3 to 3pm', 'MATH 2341 has Exam 1 in place of class on Wed, Feb 3, so nothing was changed.'],
    ['move diff eq tomorrow to 11:45', 'MATH 2341 is already at that time, so nothing was changed.'],
    ['move diff eq to thursday', 'MATH 2341 is already on Thu, Jan 14 at 11:45am, so nothing was changed.'],
    ['move soccer to 7am', '7am has already passed, so nothing was changed.'],
    ['move diff eq tomorrow', 'Say where to move MATH 2341 to, so nothing was changed.'],
    ['reschedule diff eq', 'Say where to move MATH 2341 to, so nothing was changed.'],
    ['move dentist to later', 'Say where to move Dentist to, so nothing was changed.'],
    ['move dentist forward 2 days', 'Say the new day or time, so nothing was changed.'],
    ['move it to friday', 'Say what to move, so nothing was changed.'],
    ['move class to 3', '2 classes meet on Tue, Jan 12. Say which one, so nothing was changed.'],
    ['move cs to 5', 'CS 3500 or CS 2510? Say which one, so nothing was changed.'],
    ['move my 6am to 3', 'Couldn’t find anything at that time, so nothing was changed.'],
    ['push yoga to thursday', 'Couldn’t find yoga, so nothing was changed.'],
    ['move club meeting to friday', 'Couldn’t find club meeting, so nothing was changed.'],
    ['move diff eq tutoring to 6pm', 'Couldn’t find diff eq tutoring, so nothing was changed.'],
    ['move work dinner to friday', 'Couldn’t find work dinner, so nothing was changed.'],
    ['move hw 4 and hw 5 to monday', 'Couldn’t find hw 5, so nothing was changed.'],
    ['move hw 4 and 5 to monday', 'Couldn’t find hw 5, so nothing was changed.'],
    ['move gym to tuesday and thursday', 'Say one day or time to move it to, so nothing was changed.'],
    ['move gym to 5 or 6', 'Say one day or time to move it to, so nothing was changed.'],
    ['move hw 4 friday to monday the 18th at 3 or 4', 'Say one day or time to move it to, so nothing was changed.'],
    ['zumba got pushed back an hour', 'Couldn’t find zumba, so nothing was changed.'],
    ['move physics final to april 20', 'Couldn’t find physics final, so nothing was changed.'],
    ['move physics lab to friday', 'Couldn’t find physics lab, so nothing was changed.'],
    ['move physics section to friday', 'Couldn’t find physics section, so nothing was changed.'],
    ['move physics seminar to friday', 'Couldn’t find physics seminar, so nothing was changed.'],
    ['move weekly meeting to 3', 'Couldn’t find weekly meeting, so nothing was changed.'],
    ['gym was cancelled so dinner moved to 8', 'Say those one at a time, so nothing was changed.'],
    ['move all my classes tomorrow to friday', 'Quick add moves one thing at a time, so nothing was changed.'],
    ['don’t move dentist to friday', 'That says not to, so nothing was changed.'],
    ['move dentist to feb 30', 'There’s no February 30, so nothing was changed.'],
  ])('refuses: %s', (text, message) => {
    expect(refusal(() => say(text))).toBe(message);
  });

  it('refuses a meeting already cancelled', () => {
    expect(refusal(() => say('move diff eq tomorrow to 3', make({ completions: [done({ class_id: 'deq', occurrence_time: '11:45:00' })] }))))
      .toBe('MATH 2341 is already marked done on Wed, Jan 13, so nothing was changed.');
    expect(refusal(() => say('move gym tomorrow to 7pm', make({ completions: [done({ event_id: 'gym' })] }))))
      .toBe('Gym is already marked done on Wed, Jan 13, so nothing was changed.');
  });

  it('moves one-time events and coursework the same way', () => {
    expect(say('postpone dentist until friday')).toMatchObject([{ action: 'move', id: 'dentist', set: { starts_at: at('2027-01-15', '15:00') } }]);
    expect(say('move dentist to 4-5:30')).toMatchObject([{ set: { starts_at: at('2027-01-13', '16:00'), duration_minutes: 90 }, before: { duration_minutes: 60 } }]);
    expect(say('move dinner to 8')).toMatchObject([{ id: 'dinner', set: { starts_at: at('2027-01-15', '20:00') } }]);
    expect(say('push physics midterm back a week')).toMatchObject([{ id: 'mid', set: { due_at: at('2027-02-11', '09:15') } }]);
    expect(say('hw 4 got moved to monday')).toMatchObject([{ id: 'hw4', set: { due_at: at('2027-01-18', '23:59') } }]);
    expect(say('move hw 4 to thursday midnight')[0].date).toBe('2027-01-14');
  });

  it.each([
    ['move dentist to thursday and add gym at 5', ['move: Moved Dentist to Thu 3pm', 'add: Gym 5–6pm']],
    ['add gym at 5 and move dentist to thursday', ['add: Gym 5–6pm', 'move: Moved Dentist to Thu 3pm']],
    ['gym was cancelled and dinner with sam moved to 8', ['done: Marked done: Gym Jan 11', 'move: Moved Dinner with Sam to Fri 8pm']],
    ['gym was cancelled and dinner moved to 8pm', ['done: Marked done: Gym Jan 11', 'add: Dinner 8–9pm']],
    ['dinner with sam moved to 8 and gym was cancelled', ['move: Moved Dinner with Sam to Fri 8pm', 'done: Marked done: Gym Jan 11']],
    ['cancel gym and move dentist to thursday', ['done: Marked done: Gym Wed', 'move: Moved Dentist to Thu 3pm']],
    ['delete the dentist and move hw 4 to monday', ['delete: Deleted: Dentist Wed', 'move: Moved HW 4 (CS 2510) to Mon 11:59pm']],
    ['move diff eq to 3pm and physics to 4pm', ['move: Moved MATH 2341 Wed 11:45am to 3–4:05pm', 'move: Moved PHYS 1151 Wed 9:15am to 4–5:05pm']],
    ['move dentist and gym to friday', ['move: Moved Dentist to Fri 3pm', 'move: Moved Gym Wed 5pm to Fri 5–6pm']],
  ])('several things: %s', (text, wanted) => {
    expect(summaries(text)).toEqual(wanted);
  });
});

it('a moved class can be cancelled or moved again by its usual name', () => {
  const friday = event('again', 'MATH 2341 Differential Equations', at('2027-01-15', '15:00'));
  const snap = make({ events: [...events, friday], completions: [done({ class_id: 'deq', occurrence_time: '11:45:00' })] });
  expect(say('cancel diff eq friday', snap)).toMatchObject([{ action: 'done', id: 'again' }]);
  expect(say('move diff eq friday to 5pm', snap)).toMatchObject([{ action: 'move', id: 'again', set: { starts_at: at('2027-01-15', '17:00') } }]);
});

describe('sentences that only look like a move', () => {
  it.each([
    'Move-in day aug 28', 'moving to new apartment saturday 10am', 'Push day gym fri 6am', 'Push day gym fri 5pm to 6pm', 'movie night sat 8pm',
    'Shift at cafe mon 4-9pm', 'Shift at cafe mon 4 to 9pm', 'shift fri 1:35pm to 9pm', 'i have a shift fri 4 to 9', 'shift change meeting tue 3pm',
    'Bump fire concert fri', 'Bump fire concert fri 8pm to 11pm', 'Switch tournament sat 2pm', 'change oil saturday 10am', 'change oil saturday 10 to 11am',
    'Move your body dance class thu 6pm', 'change flight friday 3pm to 5pm', 'moving day saturday', 'move out friday', 'reschedule haircut friday 3pm',
    'talk to dean about moving to friday', 'flight to boston friday 3pm', 'house party moved fri 8 to 11', 'push notifications demo friday 2pm',
    'add move diff eq to 3pm', 'shift 4 to 9', 'shift 1 to 5', 'change 4 to 5', 'shift from 4 to 9', 'shift 4 to 9 at the cafe',
  ])('stays an add, exactly as before: %s', (text) => {
    const snap = make();
    const before = parseRequests(text, snap.now, tz, classes).flatMap((r) => planRuleRequest(r, snap, true));
    expect(before).toMatchObject([{ action: 'add' }]);
    expect(say(text)).toEqual(before);
  });

  it('an event whose own name has the verb in it', () => {
    const cafe = make({ events: [event('shift', 'Shift at cafe', at('2027-01-14', '16:00')), event('oil', 'Change oil', at('2027-01-13', '10:00'))] });
    expect(say('Shift at cafe thu 4 to 9pm', cafe)).toMatchObject([{ action: 'add', durationMinutes: 300 }]);
    expect(say('change oil saturday 10am', cafe)).toMatchObject([{ action: 'add' }]);
  });
});

describe('something else that was moved', () => {
  it.each([
    ['haircut moved to friday 3pm', 'Haircut', '2027-01-15', '15:00'],
    ['yoga got moved to 3pm', 'Yoga', '2027-01-12', '15:00'],
    ['lunch with maya is at 1 now', 'Lunch with maya', '2027-01-12', '13:00'],
    ['lunch with Maya at 1 instead', 'Lunch with Maya', '2027-01-12', '13:00'],
    ['physics office hours moved to thursday 3pm', 'Physics office hours', '2027-01-14', '15:00'],
    ['diff eq tutoring moved to 6pm', 'Diff eq tutoring', '2027-01-12', '18:00'],
    ['science fair moved to friday 10am', 'Science fair', '2027-01-15', '10:00'],
    ['computer science club moved to friday 6pm', 'Computer science club', '2027-01-15', '18:00'],
    ['engineering career fair moved to thursday 1pm', 'Engineering career fair', '2027-01-14', '13:00'],
    ['club meeting rescheduled for wednesday 7pm', 'Club meeting', '2027-01-13', '19:00'],
    ['club meeting is at 7pm now', 'Club meeting', '2027-01-12', '19:00'],
    ['work dinner moved to friday 6pm', 'Work dinner', '2027-01-15', '18:00'],
    ['dinner moved to 8pm', 'Dinner', '2027-01-12', '20:00'],
    ['capstone meeting moved to friday 2pm', 'Capstone meeting', '2027-01-15', '14:00'],
    ['project meeting moved to friday 2pm', 'Project meeting', '2027-01-15', '14:00'],
  ])('is added where it goes, under its own name: %s', (text, title, date, time) => {
    expect(say(text)).toMatchObject([{ action: 'add', type: 'event', title, date, time }]);
  });

  it.each([
    ['quiz 3 moved to jan 20', 'Quiz 3', '2027-01-20', null],
    ['quiz 3 on jan 20 instead', 'Quiz 3', '2027-01-20', null],
    ['quiz 3 friday moved to jan 20', 'Quiz 3', '2027-01-20', null],
    ['hw 5 moved to jan 25', 'Hw 5', '2027-01-25', null],
    ['lab 4 moved to jan 22', 'Lab 4', '2027-01-22', null],
    ['physics exam 2 moved to feb 20', 'Physics exam 2', '2027-02-20', null],
    ['midterm 2 moved to march 3', 'Midterm 2', '2027-03-03', null],
    ['problem set 3 moved to february 2 at 5pm', 'Problem set 3', '2027-02-02', '17:00'],
    ['yoga moved from 5 to 6', 'Yoga', '2027-01-12', '18:00'],
    ['physics final moved to april 20 at 9am', 'Physics final', '2027-04-20', '09:00'],
    ['physics final exam moved to april 20 at 9am', 'Physics final exam', '2027-04-20', '09:00'],
    ['physics final is on april 20 now', 'Physics final', '2027-04-20', null],
    ['weekly meeting moved to 3', 'Weekly meeting', '2027-01-12', '15:00'],
    ['physics lab moved to friday 3pm', 'Physics lab', '2027-01-15', '15:00'],
    ['physics discussion moved to friday 3pm', 'Physics discussion', '2027-01-15', '15:00'],
    ['physics recitation moved to friday 3pm', 'Physics recitation', '2027-01-15', '15:00'],
  ])('keeps its whole name and the day it moved to: %s', (text, title, date, time) => {
    expect(say(text)).toMatchObject([{ action: 'add', title, date, ...(time ? { time } : {}) }]);
  });

  const names = ['quiz 3', 'hw 5', 'lab 4', 'exam 2', 'midterm 2', 'problem set 12', 'chapter 7', 'week 3', 'project 1', 'bio quiz 10', 'reading 30'];
  const places = ['jan 20', 'march 3', 'february 2 at 5pm', 'friday', 'friday 3pm', 'tomorrow at 10am', '3pm', 'noon', 'the 21st', '1/25', 'thursday 4-5:30pm'];
  it.each(names.flatMap((name) => places.map((place) => [name, place])))('%s moved to %s lands on that day and time', (name, place) => {
    const wanted = parseRule(`Lunch ${place}`, make().now, tz);
    const [plan, ...more] = say(`${name} moved to ${place}`);
    expect(more).toEqual([]);
    expect(plan).toMatchObject({ action: 'add', date: wanted.date, ...(wanted.time ? { time: wanted.time } : {}) });
    expect(plan.title.toLowerCase()).toBe(name);
  });

  it('a class’s work that isn’t on the calendar is added as work', () => {
    expect(say('physics lab report moved to friday')).toMatchObject([{ action: 'add', type: 'coursework', title: 'Physics lab report', date: '2027-01-15', class: { id: 'phys' } }]);
  });
});

describe('which exam or session is meant', () => {
  it('“exam” is the only one coming up, or asks', () => {
    expect(say('move physics exam to feb 11')).toMatchObject([{ action: 'move', id: 'mid' }]);
    const two = make({ coursework: [...coursework, work('fin', 'Final', 'exam', 'phys', at('2027-04-19', '09:00'), 120)] });
    expect(refusal(() => say('move physics exam to feb 11', two))).toMatch(/Say which one, so nothing was changed\.$/);
    expect(say('physics final moved to april 20 at 9am', two)).toMatchObject([{ action: 'move', id: 'fin' }]);
    expect(say('move physics midterm to feb 11', two)).toMatchObject([{ action: 'move', id: 'mid' }]);
  });

  it('a lab is a class only when the class is named one', () => {
    const chem = [klass('lec', 'CHEM 1211 General Chemistry', [3], '10:00', '11:00'), klass('lab', 'CHEM 1212 Chemistry Lab', [4], '10:00', '13:00')];
    expect(say('move chem lab to friday', make({ classes: chem, allClasses: chem }))).toMatchObject([{ occurrence: { id: 'lab' } }]);
    expect(say('physics lecture moved to friday')).toMatchObject([{ occurrence: { id: 'phys' } }]);
    expect(say('move physics class to friday')).toMatchObject([{ occurrence: { id: 'phys' } }]);
  });
});

describe('moving a meeting that was moved already', () => {
  const title = 'MATH 2341 Differential Equations';
  const again = make({ events: [...events, event('copy', title, at('2027-01-13', '15:00'))], completions: [done({ class_id: 'deq', occurrence_time: '11:45:00' })] });

  it.each([
    ['actually move diff eq to 4pm', at('2027-01-13', '16:00')],
    ['move diff eq tomorrow to 4', at('2027-01-13', '16:00')],
    ['diff eq tomorrow is at 5 now', at('2027-01-13', '17:00')],
    ['move diff eq tomorrow to friday', at('2027-01-15', '15:00')],
  ])('moves the one-time copy: %s', (text, starts_at) => {
    expect(say(text, again)).toMatchObject([{ action: 'move', id: 'copy', set: { starts_at } }]);
  });

  it('leaves the copy alone when another day is named', () => {
    expect(say('move diff eq thursday to 5', again)).toMatchObject([{ occurrence: { id: 'deq', date: '2027-01-14' } }]);
  });

  it('works for a weekly event, and for a plan that names the class', () => {
    const gym = make({ events: [...events, event('copy', 'Gym', at('2027-01-13', '19:00'))], completions: [done({ event_id: 'gym' })] });
    expect(say('move gym to 8', gym)).toMatchObject([{ id: 'copy', set: { starts_at: at('2027-01-13', '20:00') } }]);
    const planned: PlanAction = { op: 'move', target: { type: 'class', ids: ['deq'], from: '2027-01-13', to: '2027-01-13' }, toTime: '16:00' };
    expect(resolveAction(planned, again, 'x')).toMatchObject([{ id: 'copy' }]);
  });
});

describe('a move and a change Gemini planned for one meeting', () => {
  const plans = (actions: PlanAction[]) => foldEdits(actions, make()).flatMap((a) => resolveAction(a, make(), a.said ?? 'x'));
  const thursday = { from: '2027-01-14', to: '2027-01-14' };
  const soccer = (o: Partial<PlanAction>): PlanAction => ({ op: 'update', target: { type: 'event', ids: ['soccer'] }, ...o });

  it('changes the moved copy, never the series', () => {
    const got = plans([
      { op: 'move', said: 'move club soccer thursday to 8pm', target: { type: 'event', ids: ['soccer'], ...thursday }, toTime: '20:00' },
      soccer({ said: 'in curry', location: 'Curry' }), soccer({ color: '#123456' }), soccer({ notes: ['Shin guards'] }), soccer({ title: 'Finals' }), soccer({ durationMinutes: 45 }),
    ]);
    expect(got).toMatchObject([{
      occurrence: { id: 'soccer', date: '2027-01-14' },
      added: { title: 'Finals', location: 'Curry', color: '#123456', notes: 'Cleats\nShin guards', durationMinutes: 45, startsAt: at('2027-01-14', '20:00') },
    }]);
    expect(got[0].summary).toBe('Moved Club soccer Thu 9pm to 8–8:45pm at Curry, now Finals, new color, notes updated');
  });

  it('works for a class, and keeps its name when the move repeats it', () => {
    const got = plans([
      { op: 'move', title: 'Diff Eq', color: '#ffffff', target: { type: 'class', ids: ['deq'], from: '2027-01-13', to: '2027-01-13' }, toTime: '15:00' },
      { op: 'update', target: { type: 'class', ids: ['deq'] }, location: 'Snell 200' },
    ]);
    expect(got).toMatchObject([{ added: { title: 'MATH 2341 Differential Equations', color: '#16a34a', location: 'Snell 200' } }]);
  });

  it('leaves a change to the whole series, or to something else, as it is', () => {
    const move: PlanAction = { op: 'move', target: { type: 'event', ids: ['soccer'], ...thursday }, toTime: '20:00' };
    expect(plans([move, soccer({ said: 'its in curry every week', location: 'Curry' })])).toMatchObject([{ added: { location: 'Carter Field' } }, { action: 'update', id: 'soccer' }]);
    expect(plans([move, { op: 'update', target: { type: 'event', ids: ['dentist'] }, location: 'Curry' }])).toMatchObject([{}, { action: 'update', id: 'dentist' }]);
  });
});

describe('a move Gemini planned', () => {
  const plan = (type: PlanTarget['type'], ids: string[], target: Partial<PlanTarget>, action: Partial<PlanAction>, snap = make()) =>
    resolveAction({ op: 'move', target: { type, ids, ...target }, ...action }, snap, action.said ?? 'x');
  const wed = { from: '2027-01-13', to: '2027-01-13' };

  it('moves the meeting its target names', () => {
    expect(plan('class', ['deq'], wed, { toTime: '15:00' })).toMatchObject([{ occurrence: { id: 'deq', date: '2027-01-13' }, added: { time: '15:00' } }]);
    expect(plan('event', ['soccer'], {}, { shiftDays: 1 })).toMatchObject([{ occurrence: { date: '2027-01-12' }, added: { date: '2027-01-13' } }]);
    expect(plan('class', ['deq'], { from: '2027-01-17', to: '2027-01-23', weekdays: [3] }, { toTime: '15:00' })).toMatchObject([{ occurrence: { date: '2027-01-20' } }]);
  });

  it('checks the calendar whatever the plan says', () => {
    expect(refusal(() => plan('class', ['deq'], { from: '2027-01-15' }, { toTime: '15:00' }))).toMatch(/doesn’t meet on Fri, Jan 15/);
    expect(refusal(() => plan('event', ['gym'], {}, { said: 'move gym to 8am every week', toTime: '08:00' }))).toMatch(/one week at a time/);
    expect(refusal(() => plan('class', ['deq', 'phys'], wed, { toTime: '15:00' }))).toMatch(/^PHYS 1151 or MATH 2341\?|^MATH 2341 or PHYS 1151\?/);
    expect(refusal(() => plan('class', ['deq'], wed, {}))).toBe('Say where to move MATH 2341 to, so nothing was changed.');
  });
});

it('one line sums up a move beside other changes', () => {
  const plans = say('move diff eq to 3pm and add gym at 5');
  expect(plain(summarizeChanges(plans, '2027-01-12', tz).summary)).toBe('Moved MATH 2341 Wed 11:45am to 3–4:05pm · Added Gym 5–6pm');
});
