import { describe, expect, it } from 'vitest';
import type { QuickAddAddPlan, QuickAddDeletePlan, QuickAddDonePlan, QuickAddEditPlan, QuickAddPlan, QuickAddUndonePlan } from '../../shared/quick-add.js';
import { zonedToUtc } from '../../shared/time.js';
import { summarizeChanges } from './summary.js';

const tz = 'America/New_York';
const today = '2026-12-17';

const done = (title: string, date: string, extra: Partial<QuickAddDonePlan> = {}): QuickAddDonePlan => ({
  action: 'done', type: 'class', id: title, title, date, startsAt: `${date}T15:00:00.000Z`, perOccurrence: true, times: ['10:00'], summary: `Marked done: ${title} ${date}`, ...extra,
});
const work = (title: string, date = '2026-12-18') => done(title, date, { type: 'coursework', perOccurrence: false, times: undefined });
const add = (summary: string, extra: Partial<QuickAddAddPlan> = {}): QuickAddAddPlan => ({
  action: 'add', type: 'event', title: summary, kind: 'event', date: today, time: '15:00', startsAt: `${today}T20:00:00.000Z`, durationMinutes: 60,
  location: null, color: null, class: null, filled: [], summary, ...extra,
});
const undone = (title: string, date: string): QuickAddUndonePlan => ({ ...done(title, date), action: 'undone', completionIds: [], summary: `${title} is back on` });
const edit = (action: 'move' | 'update', summary: string): QuickAddEditPlan => ({
  action, type: 'event', id: summary, title: summary, date: today, startsAt: `${today}T20:00:00.000Z`, set: {}, before: {}, summary,
});
const run = (plans: QuickAddPlan[]) => {
  const { headline, details } = summarizeChanges(plans, today, tz);
  return { headline, details: details.map((line) => line.replaceAll('\u00a0', ' ')) };
};
const fits = ({ headline, details }: { headline: string; details: string[] }) => {
  for (const line of [headline, ...details]) expect(line.length).toBeLessThanOrEqual(60);
};

const deleted = (title: string, weekly = false): QuickAddDeletePlan => ({
  action: 'delete', type: 'event', id: title, title, date: '2026-12-18', startsAt: '2026-12-18T20:00:00.000Z', weekly, summary: `Deleted: ${title} ${weekly ? 'every week' : 'Fri'}`,
});

describe('summarizeChanges: deletes', () => {
  it('names what was deleted, apart from what was marked done', () => {
    expect(summarizeChanges([deleted('Dentist'), deleted('Lunch')], today, tz).summary).toBe('Deleted: Dentist & Lunch Fri');
    expect(summarizeChanges([work('Essay'), deleted('Gym', true)], today, tz).summary).toBe('Done: Essay Fri · Deleted: Gym every week');
    expect(run([deleted('Dentist'), deleted('Lunch'), deleted('Gym', true)])).toEqual({
      headline: 'Deleted 3 events', details: ['Deleted: Dentist Fri', 'Deleted: Lunch Fri', 'Deleted: Gym every week'],
    });
  });
});

describe('summarizeChanges: the push’s headline and lines', () => {
  it('one change keeps its own summary', () => {
    expect(run([add('Dentist Fri 3–4pm')])).toEqual({ headline: 'Dentist Fri 3–4pm', details: [] });
    expect(run([done('MATH 2331', '2026-12-21', { summary: 'Marked done: MATH 2331 Mon' })])).toEqual({ headline: 'Marked done: MATH 2331 Mon', details: [] });
  });

  it('two changes are both said in full', () => {
    const plans = [done('MATH 2331', '2026-12-21', { summary: 'Marked done: MATH 2331 Mon' }), add('Dentist Fri 3–4pm')];
    expect(run(plans)).toEqual({ headline: 'Marked done: MATH 2331 Mon · Added Dentist Fri 3–4pm', details: [] });
  });

  it('many changes: counts in the headline, then two subjects and how many more', () => {
    const classes = ['MATH 2341 Differential Equations', 'CS 3500 Object-Oriented Design', 'PHYS 1151 Physics'];
    const plans = [
      ...classes.flatMap((c) => ['2026-12-21', '2026-12-22', '2026-12-23'].map((d) => done(c, d))),
      add('Gym Mon, Wed, Fri 7am'), add('Lunch Fri noon'), add('Dentist Tue 3pm'),
    ];
    const out = run(plans);
    expect(out).toEqual({ headline: 'Marked 9 classes done, added 3 events', details: ['MATH 2341: Mon, Tue, Wed', 'CS 3500: Mon, Tue, Wed', '+4 more'] });
    fits(out);
  });

  it('counts every meeting of a day', () => {
    const plans = [done('CS 3500 OOD', '2026-12-18', { times: ['10:00', '14:00'] }), done('CS 3500 OOD', '2026-12-21'), done('CS 3500 OOD', '2026-12-22')];
    expect(run(plans)).toEqual({ headline: 'Marked 4 classes done', details: ['CS 3500: Fri, Mon, Tue'] });
  });

  it('mixed verbs drop the nouns', () => {
    const plans = [
      done('MATH 2341', '2026-12-21'), done('MATH 2341', '2026-12-22'), done('MATH 2341', '2026-12-23'),
      edit('move', 'Moved Dentist to Thu 3pm'), undone('PHYS 1151 Physics', '2026-12-18'),
    ];
    const out = run(plans);
    expect(out).toEqual({ headline: 'Marked 3 done, moved 1, back on 1', details: ['MATH 2341: Mon, Tue, Wed', 'Moved Dentist to Thu 3pm', 'Back on: PHYS 1151 Fri'] });
    fits(out);
  });

  it('a list of days reads one way: weekdays this week, else dates with the month said once', () => {
    const plans = [add('Gym'), add('Lunch'), done('MATH 2341 Diff Eq', '2026-12-23'), done('MATH 2341 Diff Eq', '2026-12-30'), done('MATH 2341 Diff Eq', '2027-01-04')];
    expect(run(plans).details).toContain('MATH 2341: Dec 23, 30, Jan 4');
    const soon = [add('Gym'), add('Lunch'), done('MATH 2341 Diff Eq', '2026-12-17'), done('MATH 2341 Diff Eq', '2026-12-21')];
    expect(run(soon).details).toContain('MATH 2341: today, Mon');
  });

  it('updates and coursework', () => {
    const plans = [work('HW 4'), work('HW 5'), work('HW 6'), edit('update', 'Capstone project: 50%')];
    expect(run(plans)).toEqual({ headline: 'Marked 3 items done, updated 1 event', details: ['Done: HW 4, HW 5, HW 6', 'Capstone project: 50%'] });
  });

  it('many changes of one kind that only undo', () => {
    const plans = [undone('PHYS 1151', '2026-12-18'), undone('PHYS 1151', '2026-12-21'), undone('PHYS 1151', '2026-12-22')];
    expect(run(plans)).toEqual({ headline: 'Put 3 classes back on', details: ['Back on: PHYS 1151 Fri, Mon, Tue'] });
  });

  it('adds only', () => {
    expect(run([add('A Fri 3pm'), add('B Fri 4pm'), add('C Fri 5pm')])).toEqual({ headline: 'Added 3 events', details: ['Added A Fri 3pm', 'Added B Fri 4pm', 'Added C Fri 5pm'] });
  });

  it('more than three days of one class: a count and the stretch', () => {
    const dates = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-28', '2026-12-31'];
    expect(run(dates.map((d) => done('MATH 2341 Differential Equations', d))).details).toEqual(['MATH 2341: 5 classes Dec 21–31']);
  });

  it('a weekly event done on several days', () => {
    const plans = ['2026-12-18', '2026-12-22', '2026-12-25'].map((d) => done('Club soccer', d, { type: 'event', times: undefined }));
    expect(run(plans)).toEqual({ headline: 'Marked 3 events done', details: ['Club soccer: Dec 18, 22, 25'] });
  });

  it('long names are cut so every line fits a phone', () => {
    const long = 'Introduction to the History and Philosophy of Science and Technology';
    const out = run([
      done(long, '2026-12-21'), done(long, '2026-12-22'), add(`${long} Fri 3–4pm`),
      work(`${long} essay`), work(`${long} reading`), work('HW 1'),
    ]);
    fits(out);
    expect(out.details).toHaveLength(3);
    expect(out.details[0]).toMatch(/…: Mon, Tue$/);
  });

  it('names that don’t fit on the Done line are counted', () => {
    const out = run(Array.from({ length: 30 }, (_, i) => work(`Problem set ${i + 1}`)));
    fits(out);
    expect(out.headline).toBe('Marked 30 items done');
    expect(out.details[0]).toMatch(/^Done: Problem set 1, Problem set 2, .* \+\d+ more$/);
  });
});

describe('summarizeChanges: the one line in the app', () => {
  const say = (plans: QuickAddPlan[]) => {
    const { summary } = summarizeChanges(plans, today, tz);
    expect(summary.length).toBeLessThanOrEqual(80);
    return summary.replaceAll('\u00a0', ' ');
  };
  const practice = (date: string, time = '18:00', extra: Partial<QuickAddAddPlan> = {}) => add(`Dance practice ${date}`, {
    title: 'Dance practice', date, time, startsAt: zonedToUtc(date, time, tz).toISOString(), ...extra,
  });

  it('one thing on several days is named once, with its days and time', () => {
    expect(say(['2026-12-21', '2026-12-22', '2026-12-23'].map((d) => practice(d)))).toBe('Added Dance practice Mon, Tue, Wed 6–7pm');
    expect(say(['2026-12-21', '2026-12-22'].map((d) => practice(d, '18:00', { location: 'Marino' })))).toBe('Added Dance practice at Marino Mon, Tue 6–7pm');
  });

  it('a short list of days never breaks across lines', () => {
    expect(summarizeChanges(['2026-12-21', '2026-12-22', '2026-12-23'].map((d) => practice(d)), today, tz).summary).toContain('Mon,\u00a0Tue,\u00a0Wed');
  });

  it('a time or place that differs by day is left out', () => {
    expect(say([practice('2026-12-21'), practice('2026-12-22', '19:00', { location: 'Marino' })])).toBe('Added Dance practice Mon, Tue');
  });

  it('two of one thing on one day are counted, and so are the ones left out', () => {
    expect(say([practice('2026-12-21', '09:00'), practice('2026-12-21', '18:00'), practice('2026-12-22')])).toBe('Added Dance practice ×3 Mon, Tue');
    const others = Array.from({ length: 6 }, (_, i) => add(`Rehearsal number ${i + 1}`, { date: '2026-12-22' }));
    expect(say([...others, practice('2026-12-21'), practice('2026-12-22')])).toBe('Added Rehearsal number 1, Rehearsal number 2, Rehearsal number 3 Tue +5 more');
  });

  it('days in a row and long stretches are shortened', () => {
    expect(say(['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23'].map((d) => practice(d)))).toBe('Added Dance practice Sun–Wed 6–7pm');
    expect(say(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'].map((d) => practice(d)))).toBe('Added Dance practice Dec 28–Jan 1 6–7pm');
    expect(say(['2026-12-28', '2026-12-30', '2027-01-04'].map((d) => practice(d)))).toBe('Added Dance practice Dec 28, 30, Jan 4 6–7pm');
    expect(say(['2026-12-21', '2026-12-23', '2026-12-28', '2026-12-30', '2027-01-04', '2027-01-06'].map((d) => practice(d)))).toBe('Added Dance practice 6 times Dec 21–Jan 6 6–7pm');
  });

  it('each kind of change is named, in the order it was asked for', () => {
    expect(say([
      done('MATH 2341 Differential Equations', '2026-12-21'), done('MATH 2341 Differential Equations', '2026-12-23'),
      add('Dentist Fri 3–4pm', { title: 'Dentist' }), edit('move', 'Moved Lab to Thu 3pm'),
    ])).toBe('Done: MATH 2341 Mon, Wed · Added Dentist Fri 3–4pm · Moved Lab to Thu 3pm');
  });

  it('classes off on the same days share them', () => {
    const classes = ['MATH 2341 Differential Equations', 'CS 3500 Object-Oriented Design', 'PHYS 1151 Physics'];
    expect(say(classes.map((c) => done(c, today)))).toBe('Done: MATH 2341, CS 3500 & PHYS 1151 today');
    expect(say(classes.flatMap((c) => ['2026-12-21', '2026-12-22'].map((d) => done(c, d))))).toBe('Done: MATH 2341, CS 3500 & PHYS 1151 Mon, Tue');
  });

  it('coursework, things put back on and progress', () => {
    expect(say([work('HW 4'), work('HW 5'), edit('update', 'Capstone project: 50%')])).toBe('Done: HW 4 & HW 5 Fri · Capstone project: 50%');
    expect(say([undone('PHYS 1151 Physics', '2026-12-18'), undone('PHYS 1151 Physics', '2026-12-21')])).toBe('Back on: PHYS 1151 Fri, Mon');
    expect(say([{ ...undone('HW 4', today), type: 'coursework', perOccurrence: false }, { ...undone('HW 5', today), type: 'coursework', perOccurrence: false }])).toBe('Open again: HW 4 & HW 5 today');
    const reading = (date: string) => add(`Reading due ${date}`, { type: 'coursework', kind: 'assignment', title: 'Reading', date, class: { id: 'c1', name: 'ENGW 1111' } });
    expect(say([reading('2026-12-21'), reading('2026-12-22')])).toBe('Added Reading due Mon, Tue');
  });

  it('drops times before names, then counts the rest', () => {
    const at = (title: string, day: string) => add(`${title} at Curry Student Center ${day} 3–4pm`, { title, date: '2026-12-21' });
    expect(say([at('Lunch', 'Mon'), at('Gym', 'Mon'), at('Dentist', 'Mon')])).toBe('Added Lunch, Gym & Dentist Mon');
    expect(say(Array.from({ length: 30 }, (_, i) => work(`Problem set ${i + 1}`)))).toBe('Done: Problem set 1, Problem set 2, Problem set 3, Problem set 4 Fri +26 more');
  });

  it('homework says the day it was due, the day its Undo is listed under', () => {
    expect(say([work('HW 4'), work('HW 5', '2026-12-21')])).toBe('Done: HW 4 Fri · HW 5 Mon');
  });

  it('a weekly event still reads as weekly when it is shortened', () => {
    const weekly = add('Study group at Curry Student Center Mon, Wed 7–8am until Apr 28', { title: 'Study group', repeat: { weekdays: [1, 3], until: '2027-04-28' } });
    const dentist = add('Dentist at Downtown Dental Associates Mon 3–4pm', { title: 'Dentist', date: '2026-12-21' });
    expect(say([weekly, dentist])).toBe('Added Study group every Mon, Wed · Dentist Mon');
  });

  it('twice a day over many days gives one count', () => {
    const dates = ['2026-12-21', '2026-12-23', '2026-12-28', '2026-12-30', '2027-01-04', '2027-01-06'];
    expect(say(dates.flatMap((d) => [practice(d, '09:00'), practice(d)]))).toBe('Added Dance practice ×12 Dec 21–Jan 6');
  });

  it('the same homework in two classes names the classes', () => {
    const hw = (name: string) => add('HW 4 due Mon 11:59pm', { type: 'coursework', kind: 'assignment', title: 'HW 4', date: '2026-12-21', class: { id: name, name } });
    expect(say([hw('MATH 2341 Diff Eq'), hw('CS 3500 OOD')])).toBe('Added HW 4 (MATH 2341) due Mon 11:59pm · HW 4 (CS 3500) due Mon 11:59pm');
  });

  it('never hides a kind of change: when names don’t fit, it falls back to counts', () => {
    const long = 'Introduction to the History and Philosophy of Science';
    const plans = [
      done(long, '2026-12-21'), work(`${long} essay`), add(`${long} Fri 3–4pm`), edit('move', `Moved ${long} to Thu 3pm`), undone(long, '2026-12-22'),
    ];
    expect(say(plans)).toBe('Marked 2 done, added 1, moved 1, back on 1');
  });

  it('one change, or a weekly one, keeps its own words', () => {
    expect(say([add('Dentist Fri 3–4pm')])).toBe('Dentist Fri 3–4pm');
    expect(say([add('Gym Mon, Wed, Fri 7–8am until Apr 28', { title: 'Gym', repeat: { weekdays: [1, 3, 5], until: '2027-04-28' } }), practice('2026-12-21')]))
      .toBe('Added Gym Mon, Wed, Fri 7–8am until Apr 28 · Dance practice 2026-12-21');
  });
});
