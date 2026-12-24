import { describe, expect, it } from 'vitest';
import type { QuickAddAddPlan, QuickAddDonePlan, QuickAddEditPlan, QuickAddPlan, QuickAddUndonePlan } from '../../shared/quick-add.js';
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
  const { summary, details } = summarizeChanges(plans, today, tz);
  return { summary, details: details.map((line) => line.replaceAll('\u00a0', ' ')) };
};
const fits = ({ summary, details }: { summary: string; details: string[] }) => {
  for (const line of [summary, ...details]) expect(line.length).toBeLessThanOrEqual(60);
};

describe('summarizeChanges', () => {
  it('one change keeps its own summary', () => {
    expect(run([add('Dentist Fri 3–4pm')])).toEqual({ summary: 'Dentist Fri 3–4pm', details: [] });
    expect(run([done('MATH 2331', '2026-12-21', { summary: 'Marked done: MATH 2331 Mon' })])).toEqual({ summary: 'Marked done: MATH 2331 Mon', details: [] });
  });

  it('two changes are both said in full', () => {
    const plans = [done('MATH 2331', '2026-12-21', { summary: 'Marked done: MATH 2331 Mon' }), add('Dentist Fri 3–4pm')];
    expect(run(plans)).toEqual({ summary: 'Marked done: MATH 2331 Mon · Added Dentist Fri 3–4pm', details: [] });
  });

  it('many changes: counts in the headline, then two subjects and how many more', () => {
    const classes = ['MATH 2341 Differential Equations', 'CS 3500 Object-Oriented Design', 'PHYS 1151 Physics'];
    const plans = [
      ...classes.flatMap((c) => ['2026-12-21', '2026-12-22', '2026-12-23'].map((d) => done(c, d))),
      add('Gym Mon, Wed, Fri 7am'), add('Lunch Fri noon'), add('Dentist Tue 3pm'),
    ];
    const out = run(plans);
    expect(out).toEqual({ summary: 'Marked 9 classes done, added 3 events', details: ['MATH 2341: Mon, Tue, Wed', 'CS 3500: Mon, Tue, Wed', '+4 more'] });
    fits(out);
  });

  it('counts every meeting of a day', () => {
    const plans = [done('CS 3500 OOD', '2026-12-18', { times: ['10:00', '14:00'] }), done('CS 3500 OOD', '2026-12-21'), done('CS 3500 OOD', '2026-12-22')];
    expect(run(plans)).toEqual({ summary: 'Marked 4 classes done', details: ['CS 3500: Fri, Mon, Tue'] });
  });

  it('mixed verbs drop the nouns', () => {
    const plans = [
      done('MATH 2341', '2026-12-21'), done('MATH 2341', '2026-12-22'), done('MATH 2341', '2026-12-23'),
      edit('move', 'Moved Dentist to Thu 3pm'), undone('PHYS 1151 Physics', '2026-12-18'),
    ];
    const out = run(plans);
    expect(out).toEqual({ summary: 'Marked 3 done, moved 1, back on 1', details: ['MATH 2341: Mon, Tue, Wed', 'Moved Dentist to Thu 3pm', 'Back on: PHYS 1151 Fri'] });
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
    expect(run(plans)).toEqual({ summary: 'Marked 3 items done, updated 1 event', details: ['Done: HW 4, HW 5, HW 6', 'Capstone project: 50%'] });
  });

  it('many changes of one kind that only undo', () => {
    const plans = [undone('PHYS 1151', '2026-12-18'), undone('PHYS 1151', '2026-12-21'), undone('PHYS 1151', '2026-12-22')];
    expect(run(plans)).toEqual({ summary: 'Put 3 classes back on', details: ['Back on: PHYS 1151 Fri, Mon, Tue'] });
  });

  it('adds only', () => {
    expect(run([add('A Fri 3pm'), add('B Fri 4pm'), add('C Fri 5pm')])).toEqual({ summary: 'Added 3 events', details: ['Added A Fri 3pm', 'Added B Fri 4pm', 'Added C Fri 5pm'] });
  });

  it('more than three days of one class: a count and the stretch', () => {
    const dates = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-28', '2026-12-31'];
    expect(run(dates.map((d) => done('MATH 2341 Differential Equations', d))).details).toEqual(['MATH 2341: 5 classes Dec 21–31']);
  });

  it('a weekly event done on several days', () => {
    const plans = ['2026-12-18', '2026-12-22', '2026-12-25'].map((d) => done('Club soccer', d, { type: 'event', times: undefined }));
    expect(run(plans)).toEqual({ summary: 'Marked 3 events done', details: ['Club soccer: Dec 18, 22, 25'] });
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
    expect(out.summary).toBe('Marked 30 items done');
    expect(out.details[0]).toMatch(/^Done: Problem set 1, Problem set 2, .* \+\d+ more$/);
  });
});
