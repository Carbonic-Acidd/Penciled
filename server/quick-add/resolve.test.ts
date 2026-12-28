import { describe, expect, it } from 'vitest';
import type { PlanAction, PlanTarget, QuickAddPlan } from '../../shared/quick-add.js';
import { zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import type { SnapClass, SnapCompletion, SnapEvent, SnapWork, Snapshot } from './context.js';
import { parseRequests } from './parser.js';
import { readRule } from './span.js';
import { planRuleRequest, resolveAction } from './resolve.js';

const tz = 'America/New_York';
const now = new Date('2027-01-12T15:15:00Z');
const at = (date: string, time: string) => zonedToUtc(date, time, tz).toISOString();
const klass = (ref: string, id: string, name: string, weekdays: number[], start_time: string, end_time: string): SnapClass => ({
  ref, id, name, color: null, start_date: '2027-01-11', end_date: '2027-04-21', patterns: [{ kind: 'meeting', weekdays, start_time, end_time }],
});
const classes = [
  klass('c1', 'ood', 'CS 3500 Object-Oriented Design', [2, 5], '13:35', '15:15'),
  klass('c2', 'deq', 'MATH 2341 Differential Equations', [1, 3, 4], '11:45', '12:50'),
  klass('c3', 'phys', 'PHYS 1151 Physics for Engineering', [1, 3, 4], '09:15', '10:20'),
  klass('c4', 'fund', 'CS 2510 Fundamentals of Computer Science 2', [2, 5], '09:50', '11:30'),
];
const work = (ref: string, id: string, title: string, kind: string, class_id: string, due_at: string, more: Partial<SnapWork> = {}): SnapWork => ({
  ref, id, title, kind, class_id, due_at, is_completed: false, duration_minutes: null, progress: null, details: null, source: 'manual', is_edited: false, ...more,
});
const coursework = [
  work('w4', 'hw4', 'HW 4', 'assignment', 'fund', at('2027-01-15', '23:59')),
  work('w5', 'hw5', 'HW 5', 'assignment', 'fund', at('2027-01-15', '23:59'), { is_completed: true }),
  work('w12', 'mid', 'Midterm 1', 'exam', 'phys', at('2027-02-04', '09:15'), { duration_minutes: 65, source: 'canvas' }),
  work('w13', 'deqx', 'Exam 1', 'exam', 'deq', at('2027-02-03', '11:45'), { duration_minutes: 65 }),
  work('w14', 'eve', 'Evening Midterm', 'exam', 'deq', at('2027-02-02', '19:00'), { duration_minutes: 120 }),
  work('w15', 'eve2', 'Night Exam', 'exam', 'deq', at('2027-02-03', '19:00'), { duration_minutes: 120 }),
  work('w20', 'cap', 'Capstone project', 'project', 'ood', at('2027-04-15', '23:59'), { progress: 10 }),
];
const event = (ref: string, id: string, title: string, starts_at: string, more: Partial<SnapEvent> = {}): SnapEvent => ({
  ref, id, title, starts_at, duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, is_completed: false,
  location: null, color: null, notes: null, source: 'quick_add', is_edited: false, ...more,
});
const events = [
  event('e3', 'soccer', 'Club soccer', at('2027-01-12', '21:00'), { repeat: 'weekly', weekdays: [2, 4], repeat_until: '2027-04-30', duration_minutes: 90 }),
  event('e7', 'dentist', 'Dentist', at('2027-01-12', '15:00')),
];
const done = (id: string, klassId: string | null, eventId: string | null, date: string, time: string | null): SnapCompletion => ({
  id, class_id: klassId, event_id: eventId, occurrence_date: date, occurrence_time: time,
});
const make = (more: Partial<Snapshot> = {}): Snapshot => ({
  tz, today: '2027-01-12', now, semester: { start_date: '2027-01-11', end_date: '2027-04-21' },
  classes, allClasses: classes, coursework, events, completions: [], saved: [], past: [], ...more,
});

const target = (type: PlanTarget['type'], ids: string[], o: Partial<PlanTarget> = {}): PlanTarget => ({ type, ids, ...o });
const run = (action: PlanAction, snap = make(), input = action.said ?? 'x') => resolveAction(action, snap, input);
const mark = (t: PlanTarget, snap?: Snapshot) => run({ op: 'mark_done', target: t }, snap);
const undo = (t: PlanTarget, snap?: Snapshot) => run({ op: 'undo_done', target: t }, snap);
const days = (plans: QuickAddPlan[]) => plans.map((p) => `${p.type === 'class' || p.type === 'event' || p.type === 'coursework' ? ('id' in p ? p.id : '') : ''} ${p.date}${'times' in p && p.times ? ` ${p.times.join(',')}` : ''}`);
const refusal = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof HttpError) return `${e.status} ${e.message.replaceAll('\u00a0', ' ')}`;
    throw e;
  }
  return 'no refusal';
};
const plain = (s: string) => s.replaceAll('\u00a0', ' ');

describe('mark_done', () => {
  const week = { from: '2027-01-17', to: '2027-01-23', all: true };

  it('cancels every Diff Eq meeting the week of the 17th', () => {
    const got = mark(target('class', ['deq'], week));
    expect(days(got)).toEqual(['deq 2027-01-18 11:45', 'deq 2027-01-20 11:45', 'deq 2027-01-21 11:45']);
    expect(got[0]).toMatchObject({ action: 'done', type: 'class', perOccurrence: true, startsAt: at('2027-01-18', '11:45') });
    expect(plain(got[0].summary)).toBe('Marked done: MATH 2341 Mon');
  });

  it('keeps only the classes meeting on a snow day', () => {
    const got = mark(target('class', ['ood', 'deq', 'phys', 'fund'], { from: '2027-01-13', to: '2027-01-13', all: true }));
    expect(days(got)).toEqual(['phys 2027-01-13 09:15', 'deq 2027-01-13 11:45']);
  });

  it('refuses when none of them meet', () => {
    expect(refusal(() => mark(target('class', ['ood'], { from: '2027-01-13', to: '2027-01-13' })))).toBe('422 CS 3500 doesn’t meet on Wed, Jan 13, so nothing was marked done.');
    expect(refusal(() => mark(target('class', ['ood', 'fund'], { from: '2027-01-13', to: '2027-01-13' })))).toMatch(/^422 No classes meet on Wed/);
  });

  it('picks the nearest open meeting when not all', () => {
    expect(days(mark(target('class', ['deq'])))).toEqual(['deq 2027-01-13 11:45']);
    expect(days(mark(target('class', ['deq'], { ...week, all: false })))).toEqual(['deq 2027-01-18 11:45']);
  });

  it('skips meetings already done, and refuses when all are', () => {
    const rows = ['2027-01-18', '2027-01-20', '2027-01-21'].map((d, i) => done(`k${i}`, 'deq', null, d, '11:45:00'));
    expect(days(mark(target('class', ['deq'], week), make({ completions: rows.slice(0, 1) })))).toEqual(['deq 2027-01-20 11:45', 'deq 2027-01-21 11:45']);
    expect(refusal(() => mark(target('class', ['deq'], week), make({ completions: rows })))).toBe('409 MATH 2341 is already done Jan 17–23.');
  });

  it('refuses more than 31 days', () => {
    expect(refusal(() => mark(target('class', ['deq'], { from: '2027-01-13', to: '2027-03-13', all: true })))).toMatch(/^422 That’s more than 31 days/);
  });

  it('skips a meeting an exam took over', () => {
    expect(days(mark(target('class', ['deq'], { from: '2027-02-01', to: '2027-02-05', all: true })))).toEqual(['deq 2027-02-01 11:45', 'deq 2027-02-04 11:45']);
    expect(refusal(() => mark(target('class', ['deq'], { from: '2027-02-03', to: '2027-02-03' })))).toMatch(/^422 MATH 2341 has Exam 1 in place of class on Wed, Feb 3/);
  });

  it('narrows by time and by weekday', () => {
    const both = ['ood', 'deq'];
    expect(days(mark(target('class', both, { time: '14:00', from: '2027-01-12', to: '2027-01-12' })))).toEqual(['ood 2027-01-12 13:35']);
    expect(days(mark(target('class', ['deq'], { ...week, weekdays: [3] })))).toEqual(['deq 2027-01-20 11:45']);
  });

  it('keeps class meetings at local time across daylight saving', () => {
    const got = mark(target('class', ['deq'], { from: '2027-03-14', to: '2027-03-20', all: true }));
    expect(got.map((p) => p.startsAt)).toEqual(['2027-03-15T15:45:00.000Z', '2027-03-17T15:45:00.000Z', '2027-03-18T15:45:00.000Z']);
  });

  it('handles events: weekly by date, one-off itself', () => {
    expect(days(mark(target('event', ['soccer'], { from: '2027-01-12', to: '2027-01-12' })))).toEqual(['soccer 2027-01-12']);
    expect(mark(target('event', ['dentist']))[0]).toMatchObject({ type: 'event', perOccurrence: false, date: '2027-01-12' });
    expect(refusal(() => mark(target('event', ['dentist'], { from: '2027-01-14', to: '2027-01-14' })))).toMatch(/^422 Dentist isn’t on Thu, Jan 14/);
  });

  it('marks coursework, refusing what is done', () => {
    expect(mark(target('coursework', ['hw4']))[0]).toMatchObject({ type: 'coursework', id: 'hw4', perOccurrence: false, summary: 'Marked done: HW 4 Fri' });
    expect(days(mark(target('coursework', ['hw4', 'hw5'])))).toEqual(['hw4 2027-01-15']);
    expect(refusal(() => mark(target('coursework', ['hw5'])))).toBe('409 HW 5 is already done.');
  });

  it('falls back to the words when there is no id', () => {
    const got = run({ op: 'mark_done', said: 'finished hw 4', target: target('coursework', [], { words: 'hw 4' }) });
    expect(got[0]).toMatchObject({ action: 'done', id: 'hw4' });
    const cls = run({ op: 'mark_done', said: 'cancel diff eq friday', target: target('class', [], { words: 'diff eq', from: '2027-01-18', to: '2027-01-18' }) });
    expect(days(cls)).toEqual(['deq 2027-01-18 11:45']);
  });
});

describe('delete', () => {
  const del = (said: string, t: PlanTarget, snap?: Snapshot, input = said) => run({ op: 'delete', said, target: t }, snap, input);

  it('deletes coursework and one-off events, done ones too', () => {
    expect(del('delete hw 4', target('coursework', ['hw4']))).toEqual([
      { action: 'delete', type: 'coursework', id: 'hw4', title: 'HW 4', date: '2027-01-15', startsAt: at('2027-01-15', '23:59'), weekly: false, summary: 'Deleted: HW 4 Fri' },
    ]);
    expect(del('remove hw 5', target('coursework', ['hw5']))[0]).toMatchObject({ action: 'delete', id: 'hw5' });
    expect(del('Remove the dentist', target('event', [], { words: 'dentist' }))[0]).toMatchObject({ action: 'delete', id: 'dentist' });
  });

  it('only marks done when the sentence never says delete or remove', () => {
    expect(del('get rid of hw 4', target('coursework', ['hw4']))[0]).toMatchObject({ action: 'done', id: 'hw4' });
    expect(del('cancel the dentist', target('event', ['dentist']))[0]).toMatchObject({ action: 'done', id: 'dentist' });
    expect(del('finished hw 4', target('coursework', ['hw4']), undefined, 'finished hw 4 and delete the dentist')[0]).toMatchObject({ action: 'done' });
  });

  it('one verb covers the whole list', () => {
    expect(del('the dentist', target('event', ['dentist']), undefined, 'delete hw 4 and the dentist')[0]).toMatchObject({ action: 'delete', id: 'dentist' });
  });

  it('refuses “don’t delete”, a whole class, and an event that isn’t on that day', () => {
    for (const said of ['don’t delete hw 4', 'don’t actually delete hw 4', 'never ever remove hw 4']) {
      expect(refusal(() => del(said, target('coursework', ['hw4'])))).toBe('422 That says not to, so nothing was deleted.');
    }
    expect(del('dont forget to delete hw 4', target('coursework', ['hw4']))[0]).toMatchObject({ action: 'delete' });
    expect(refusal(() => del('delete diff eq', target('class', ['deq'])))).toMatch(/^422 Quick add can’t delete a whole class/);
    expect(refusal(() => del('delete the dentist thursday', target('event', ['dentist'], { from: '2027-01-14', to: '2027-01-14' })))).toBe('422 Dentist isn’t on Thu, Jan 14, so nothing was deleted.');
  });

  it('a list item without the word is deleted only when it is just the item’s name', () => {
    for (const said of ['get rid of the dentist', 'scrap the dentist', 'dont touch the dentist']) {
      expect(del(said, target('event', ['dentist']), undefined, `delete hw 4 and ${said}`)[0]).toMatchObject({ action: 'done' });
    }
  });

  it('refuses work due another day, and a one-off event on another weekday', () => {
    expect(refusal(() => del('delete hw 4 wednesday', target('coursework', ['hw4'], { from: '2027-01-13', to: '2027-01-13' })))).toBe('422 HW 4 isn’t due on Wed, Jan 13, so nothing was deleted.');
    expect(refusal(() => del('delete the dentist saturday', target('event', ['dentist'], { weekdays: [6] })))).toMatch(/^422 Dentist isn’t on then/);
  });

  it('deletes a weekly event whole, or crosses off just the days said', () => {
    expect(del('delete club soccer', target('event', ['soccer']))).toMatchObject([{ action: 'delete', id: 'soccer', weekly: true, summary: 'Deleted: Club soccer every week' }]);
    expect(del('delete club soccer thursday', target('event', ['soccer'], { from: '2027-01-14', to: '2027-01-14' }))).toMatchObject([{ action: 'done', id: 'soccer', date: '2027-01-14' }]);
    expect(days(del('remove diff eq wednesday', target('class', ['deq'], { from: '2027-01-13', to: '2027-01-13' })))).toEqual(['deq 2027-01-13 11:45']);
  });
});

describe('delete without Gemini', () => {
  const say = (text: string) => parseRequests(text, now, tz, classes).flatMap((r) => planRuleRequest(r, make(), true));

  it.each([
    ['delete hw 4', ['hw4']],
    ['Remove HW 5', ['hw5']],
    ['please delete my dentist appointment', ['dentist']],
    ['can you remove the capstone project', ['cap']],
    ['delte the dentist', ['dentist']],
    ['delete club soccer', ['soccer']],
    ['remove the dentist from my calendar', ['dentist']],
    ['delete fundies hw 4 off my calendar', ['hw4']],
    ['i wanna delete hw 4 friday', ['hw4']],
    ['delete the dentist and the capstone project', ['dentist', 'cap']],
  ])('%s', (text, ids) => {
    expect(say(text).map((p) => [p.action, 'id' in p && p.id])).toEqual(ids.map((id) => ['delete', id]));
  });

  it('finds a title that repeats a word', () => {
    const snap = make({ events: [event('e8', 'steps', 'Step by step rehearsal', at('2027-01-14', '15:00'))] });
    expect(parseRequests('delete step by step rehearsal', now, tz, classes).flatMap((r) => planRuleRequest(r, snap, true))).toMatchObject([{ action: 'delete', id: 'steps' }]);
  });

  it('still marks done for every other word', () => {
    expect(say('cancel the dentist')).toMatchObject([{ action: 'done', id: 'dentist' }]);
    expect(say('finished hw 4 and delete the dentist')).toMatchObject([{ action: 'done', id: 'hw4' }, { action: 'delete', id: 'dentist' }]);
  });

  it('adds what “add” names, even when that starts with remove', () => {
    expect(say('add remove stitches friday 3pm')).toMatchObject([{ action: 'add', title: 'Remove stitches', date: '2027-01-15', time: '15:00' }]);
  });

  it('crosses off one class meeting and one week of a weekly event', () => {
    expect(say('delete diff eq wednesday')).toMatchObject([{ action: 'done', id: 'deq', date: '2027-01-13' }]);
    expect(say('remove club soccer thursday')).toMatchObject([{ action: 'done', id: 'soccer', date: '2027-01-14' }]);
  });

  it.each([
    'delete the dentist and move the capstone project to friday',
    'delete the dentist and keep the capstone project',
    'delete the dentist, not the capstone project',
    'delete the dentist and work on the capstone project',
    'delete hw 4 and do hw 5 tomorrow',
    'delete the dentist and club soccer',
    'don’t just delete hw 4',
    'don’t please delete the dentist',
    'delete all my homework this week',
    'delete all my homework',
    'delete all my dentist appointments',
    'delete hw 4 wednesday',
    'remove snow after club soccer thursday',
  ])('refuses, deleting and crossing off nothing: %s', (text) => {
    expect(refusal(() => say(text))).toMatch(/^422 /);
  });

  it('never adds an event or deletes a guess when nothing fits', () => {
    expect(refusal(() => say('Delete Pottery Night friday 9pm'))).toBe('422 Couldn’t find Pottery Night to delete.');
    expect(refusal(() => say('don’t delete hw 4'))).toBe('422 That says not to, so nothing was deleted.');
    expect(refusal(() => say('delete diff eq'))).toMatch(/^422 Quick add can’t delete a whole class/);
    expect(refusal(() => say('delete'))).toMatch(/^422 Say what to delete/);
  });
});

describe('undo_done', () => {
  const rows = [done('k1', 'phys', null, '2027-01-13', '09:15:00'), done('k2', 'phys', null, '2027-01-14', '09:15:00'), done('k3', null, 'soccer', '2027-01-14', null)];

  it('brings back a class meeting', () => {
    const got = undo(target('class', ['phys'], { from: '2027-01-13', to: '2027-01-13' }), make({ completions: rows }));
    expect(got).toEqual([expect.objectContaining({ action: 'undone', id: 'phys', times: ['09:15'], completionIds: ['k1'], perOccurrence: true })]);
    expect(plain(got[0].summary)).toBe('Back on: PHYS 1151 Wed');
  });

  it('takes the nearest done meeting with no date, and every one for a range', () => {
    expect(days(undo(target('class', ['phys']), make({ completions: rows })))).toEqual(['phys 2027-01-13 09:15']);
    expect(days(undo(target('class', ['phys'], { from: '2027-01-12', to: '2027-01-16', all: true }), make({ completions: rows })))).toHaveLength(2);
  });

  it('brings back a weekly event date and a finished assignment', () => {
    expect(undo(target('event', ['soccer']), make({ completions: rows }))[0]).toMatchObject({ completionIds: ['k3'], date: '2027-01-14', perOccurrence: true });
    expect(undo(target('coursework', ['hw5']))[0]).toMatchObject({ action: 'undone', id: 'hw5', perOccurrence: false, summary: 'Open again: HW 5 Fri' });
  });

  it('refuses when nothing is done', () => {
    expect(refusal(() => undo(target('class', ['phys'])))).toBe('409 PHYS 1151 isn’t marked done.');
    expect(refusal(() => undo(target('coursework', ['hw4'])))).toBe('409 HW 4 isn’t marked done.');
  });

  it('finds the item by words', () => {
    const got = run({ op: 'undo_done', said: 'actually hw 5 is not done', target: target('coursework', [], { words: 'hw 5' }) });
    expect(got[0]).toMatchObject({ action: 'undone', id: 'hw5' });
  });
});

describe('move', () => {
  const move = (type: PlanTarget['type'], id: string, o: Partial<PlanAction>, snap?: Snapshot) => run({ op: 'move', target: target(type, [id]), ...o }, snap);

  it('keeps the time given a date, and the date given a time', () => {
    expect(move('event', 'dentist', { toDate: '2027-01-14' })[0]).toEqual({
      action: 'move', type: 'event', id: 'dentist', title: 'Dentist', date: '2027-01-14', startsAt: at('2027-01-14', '15:00'),
      set: { starts_at: at('2027-01-14', '15:00') }, before: { starts_at: at('2027-01-12', '15:00') }, summary: 'Moved Dentist to Thu 3pm',
    });
    expect(move('event', 'dentist', { toTime: '16:30' })[0]).toMatchObject({ startsAt: at('2027-01-12', '16:30'), date: '2027-01-12' });
    expect(move('event', 'dentist', { shiftDays: 7 })[0]).toMatchObject({ startsAt: at('2027-01-19', '15:00') });
  });

  it('refuses a weekly event, no destination, and a class', () => {
    expect(refusal(() => move('event', 'soccer', { shiftDays: 1 }))).toBe('422 Penciled can’t move one week of a repeating event yet, so nothing was changed.');
    expect(refusal(() => move('event', 'dentist', {}))).toMatch(/^422 Say where to move Dentist/);
    expect(refusal(() => move('class', 'deq', { shiftDays: 1 }))).toMatch(/^422 Penciled can’t move a class/);
    expect(refusal(() => move('event', 'dentist', { toDate: '2027-01-12' }))).toMatch(/^409 Dentist is already/);
  });

  it('moves a Canvas exam into that day’s meeting and marks it edited', () => {
    const got = move('coursework', 'mid', { shiftDays: 7 })[0];
    expect(got).toMatchObject({
      action: 'move', type: 'coursework', date: '2027-02-11',
      set: { due_at: at('2027-02-11', '09:15'), is_edited: true },
      before: { due_at: at('2027-02-04', '09:15'), is_edited: false },
    });
    expect(plain(got.summary)).toBe('Moved Midterm 1 (PHYS 1151) to Feb 11 9:15–10:20am');
  });

  it('keeps an evening exam in the evening', () => {
    expect(move('coursework', 'eve2', { shiftDays: 7 })[0]).toMatchObject({ set: { due_at: at('2027-02-10', '19:00') } });
  });

  it('adds a new one when “add” names an event that is on another day', () => {
    const again: PlanAction = { op: 'move', said: 'dentist for friday', target: target('event', ['dentist']), toDate: '2027-01-15' };
    expect(run(again, make(), 'add dentist for friday')[0]).toMatchObject({ action: 'add', title: 'Dentist', date: '2027-01-15' });
    expect(run(again, make(), 'dentist for friday')[0]).toMatchObject({ action: 'move', id: 'dentist' });
    const moved = { ...again, said: 'move dentist to friday' };
    expect(run(moved, make(), 'add lunch thursday and move dentist to friday')[0]).toMatchObject({ action: 'move', id: 'dentist' });
  });

  it('finds the item by words', () => {
    const got = run({ op: 'move', said: 'push my dentist thing to thursday', target: target('event', [], { words: 'dentist' }), toDate: '2027-01-14' });
    expect(got[0]).toMatchObject({ id: 'dentist', date: '2027-01-14' });
    expect(refusal(() => run({ op: 'move', target: target('event', [], { words: 'zumba' }), toDate: '2027-01-14' }))).toBe('422 Couldn’t find zumba, so nothing was changed.');
  });
});

describe('update', () => {
  const update = (type: PlanTarget['type'], id: string, o: Partial<PlanAction>) => run({ op: 'update', target: target(type, [id]), ...o });

  it('sets project progress', () => {
    expect(update('coursework', 'cap', { progress: 50 })[0]).toMatchObject({
      action: 'update', set: { progress: 50 }, before: { progress: 10 }, summary: 'Capstone project: 50%',
    });
    expect(refusal(() => update('coursework', 'hw4', { progress: 50 }))).toBe('422 Only projects have progress, so nothing was changed.');
  });

  it('changes place, title and color with the old values', () => {
    expect(update('event', 'dentist', { location: 'Snell Library', color: '#112233', title: 'Cleaning', durationMinutes: 30 })[0]).toMatchObject({
      set: { title: 'Cleaning', location: 'Snell Library', color: '#112233', duration_minutes: 30 },
      before: { title: 'Dentist', location: null, color: null, duration_minutes: 60 },
    });
    expect(update('event', 'dentist', { location: 'Snell Library' })[0].summary).toBe('Dentist: at Snell Library');
    expect(refusal(() => update('coursework', 'hw4', { location: 'Snell' }))).toMatch(/^422 Only events/);
    expect(refusal(() => update('event', 'dentist', {}))).toMatch(/^422 Say what to change/);
  });

  it('adds notes under the ones already there, a sentence as it is and a list as bullets', () => {
    expect(update('event', 'dentist', { notes: ['Bring my insurance card'] })[0]).toMatchObject({
      set: { notes: 'Bring my insurance card' }, before: { notes: null }, summary: 'Dentist: notes updated',
    });
    const noted = make({ events: events.map((e) => ({ ...e, notes: 'Room 210' })) });
    const change = (o: Partial<PlanAction>) => run({ op: 'update', target: target('event', ['dentist']), ...o }, noted)[0];
    expect(change({ notes: ['milk', 'eggs'] })).toMatchObject({ set: { notes: 'Room 210\n• milk\n• eggs' }, before: { notes: 'Room 210' } });
    expect(change({ notes: ['Room 300'], replaceNotes: true })).toMatchObject({ set: { notes: 'Room 300' } });
    expect(change({ replaceNotes: true })).toMatchObject({ set: { notes: null }, summary: 'Dentist: notes cleared' });
  });

  it('puts coursework notes in its details and marks Canvas work edited', () => {
    expect(update('coursework', 'mid', { notes: ['Chapters 1 to 4'] })[0]).toMatchObject({ set: { notes: 'Chapters 1 to 4', is_edited: true }, before: { notes: null, is_edited: false } });
  });

  it('never rewrites notes the assistant could not see', () => {
    const long = make({ events: events.map((e) => ({ ...e, notes: 'x'.repeat(501) })) });
    const change = (o: Partial<PlanAction>) => run({ op: 'update', target: target('event', ['dentist']), ...o }, long);
    expect(refusal(() => change({ notes: ['short'], replaceNotes: true }))).toMatch(/^422 The notes on Dentist are too long/);
    expect(change({ notes: ['short'] })[0]).toMatchObject({ set: { notes: `${'x'.repeat(501)}\nshort` } });
  });

  it('marks a Canvas title change as edited', () => {
    expect(update('coursework', 'mid', { title: 'Midterm A' })[0]).toMatchObject({ set: { title: 'Midterm A', is_edited: true }, before: { title: 'Midterm 1', is_edited: false } });
  });
});

describe('a weekday that has passed this week', () => {
  const saturday = make({ today: '2027-01-16', now: zonedToUtc('2027-01-16', '14:00', tz) });
  const party = (said: string, o: Partial<PlanAction> = {}) => run({ op: 'add_event', said, title: 'Party', date: '2027-01-11', time: '17:00', ...o }, saturday)[0];

  it('adds to the one coming up, unless the sentence looks back', () => {
    expect(party('add party for monday')).toMatchObject({ date: '2027-01-18', startsAt: at('2027-01-18', '17:00') });
    expect(party('party last monday')).toMatchObject({ date: '2027-01-11' });
    expect(party('party every monday', { repeatWeekdays: [1] })).toMatchObject({ date: '2027-01-18', repeat: { weekdays: [1] } });
  });

  it('moves to the one coming up', () => {
    const got = run({ op: 'move', said: 'move the dentist to monday', target: target('event', ['dentist']), toDate: '2027-01-11' }, saturday)[0];
    expect(got).toMatchObject({ date: '2027-01-18' });
  });

  it('leaves the second half of a past sentence in the past, and moves by where it goes to', () => {
    const input = 'i had lunch with sam monday and dinner with maya tuesday';
    const dinner: PlanAction = { op: 'add_event', said: 'dinner with maya tuesday', title: 'Dinner', date: '2027-01-12' };
    expect(run(dinner, saturday, input)[0]).toMatchObject({ date: '2027-01-12' });
    const move: PlanAction = { op: 'move', said: 'move yesterday’s dentist to monday', target: target('event', ['dentist']), toDate: '2027-01-11' };
    expect(run(move, saturday)[0]).toMatchObject({ date: '2027-01-18' });
  });

  it('reads the same without Gemini', () => {
    const said = 'party monday this week 5pm';
    const [request] = parseRequests(said, saturday.now, tz);
    expect(planRuleRequest(request, saturday, true)[0]).toMatchObject({ date: '2027-01-18', time: '17:00' });
  });
});

describe('add and unclear', () => {
  it('writes notes on a new event and new coursework', () => {
    expect(run({ op: 'add_event', title: 'Potluck', date: '2027-01-15', notes: ['Plates', 'Cups'] })[0]).toMatchObject({ notes: '• Plates\n• Cups' });
    expect(run({ op: 'add_coursework', classId: 'deq', kind: 'exam', title: 'Exam 2', date: '2027-01-20', notes: ['One page of notes allowed'] })[0]).toMatchObject({ notes: 'One page of notes allowed' });
  });

  it('adds a weekly event with and without an end', () => {
    const base: PlanAction = { op: 'add_event', title: 'Gym', time: '07:00', date: '2027-01-13', repeatWeekdays: [1, 3, 5] };
    expect(run(base)[0]).toMatchObject({ action: 'add', repeat: { weekdays: [1, 3, 5], until: '2027-04-21' } });
    expect(run({ ...base, repeatUntil: '2027-02-01' })[0]).toMatchObject({ repeat: { until: '2027-02-01' } });
  });

  it('adds coursework to the class chosen', () => {
    expect(run({ op: 'add_coursework', classId: 'deq', kind: 'exam', title: 'Exam 2', date: '2027-01-20' })[0]).toMatchObject({
      action: 'add', type: 'coursework', class: { id: 'deq' }, time: '11:45',
    });
  });

  it('refuses unclear and incomplete actions', () => {
    expect(refusal(() => run({ op: 'unclear', reason: 'no' }))).toMatch(/^422 Didn’t catch/);
    expect(refusal(() => run({ op: 'add_event' }))).toMatch(/^422 Didn’t catch/);
    expect(refusal(() => run({ op: 'mark_done' }))).toMatch(/^422 Didn’t catch/);
  });
});

describe('planRuleRequest', () => {
  const rule = (said: string, snap = make()) => {
    const parsed = readRule(said, now, tz);
    return planRuleRequest({ said, parsed, rule: parsed }, snap, true);
  };

  it('cancels diff eq monday', () => {
    expect(days(rule('cancel diff eq monday'))).toEqual(['deq 2027-01-18 11:45']);
  });

  it('adds a dentist visit', () => {
    expect(rule('dentist tue 3pm')[0]).toMatchObject({ action: 'add', type: 'event', time: '15:00' });
  });

  it('says a meeting is already done', () => {
    expect(refusal(() => rule('cancel diff eq monday', make({ completions: [done('k', 'deq', null, '2027-01-18', '11:45:00')] })))).toMatch(/^409 .*already done/);
  });

  it('adds instead when a finished thing is not found', () => {
    expect(rule('Skip day party saturday')[0]).toMatchObject({ action: 'add' });
  });
});

describe('error codes', () => {
  const thrown = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e;
    }
    return null;
  };
  const moveWords = (words: string, snap: Snapshot) =>
    run({ op: 'move', said: `move ${words} to friday`, target: target('coursework', [], { words }), toDate: '2027-01-22' }, snap);

  it('asks which one when the words fit two items equally, and changes nothing', () => {
    const quizzes = [...coursework, work('q1', 'qood', 'Quiz 2', 'quiz', 'ood', at('2027-01-15', '13:35')), work('q2', 'qdeq', 'Quiz 2', 'quiz', 'deq', at('2027-01-14', '11:45'))];
    expect(refusal(() => moveWords('quiz 2', make({ coursework: quizzes })))).toMatch(/\? Say which one, so nothing was changed\.$/);
  });

  it('asks which one when only words both titles share were said, and changes nothing', () => {
    const quizzes = [...coursework, work('q1', 'qood', 'Quiz 2', 'quiz', 'ood', at('2027-01-15', '13:35')), work('q2', 'ear', 'Ear training quiz 2', 'quiz', 'deq', at('2027-01-14', '11:45'))];
    expect(refusal(() => moveWords('quiz 2', make({ coursework: quizzes })))).toMatch(/\? Say which one, so nothing was changed\.$/);
  });

  it('tags an unclear action', () => {
    expect(thrown(() => run({ op: 'unclear', reason: 'no' }))).toMatchObject({ status: 422, code: 'unclear' });
  });

  it('names what is already done', () => {
    const rows = ['2027-01-18', '2027-01-20', '2027-01-21'].map((d, i) => done(`k${i}`, 'deq', null, d, '11:45:00'));
    const week = { from: '2027-01-17', to: '2027-01-23', all: true };
    expect(thrown(() => mark(target('class', ['deq'], week), make({ completions: rows })))).toMatchObject({ status: 409, code: 'already_done', subject: expect.stringMatching(/^MATH.2341$/) });
    expect(thrown(() => mark(target('coursework', ['hw5'])))).toMatchObject({ status: 409, code: 'already_done', subject: 'HW 5' });
    const both = [...coursework, work('w6', 'hw6', 'HW 6', 'assignment', 'fund', at('2027-01-15', '23:59'), { is_completed: true })];
    expect(thrown(() => mark(target('coursework', ['hw5', 'hw6']), make({ coursework: both })))).toMatchObject({ status: 409, code: 'already_done', subject: 'Those' });
  });

  it('names a meeting the rules find already done', () => {
    const said = 'cancel diff eq monday';
    const parsed = readRule(said, now, tz);
    const snap = make({ completions: [done('k', 'deq', null, '2027-01-18', '11:45:00')] });
    expect(thrown(() => planRuleRequest({ said, parsed, rule: parsed }, snap, true))).toMatchObject({
      status: 409, code: 'already_done', subject: 'MATH 2341 Differential Equations',
    });
  });
});
