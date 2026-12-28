import { describe, expect, it, vi } from 'vitest';
import type { PlanAction } from '../../shared/quick-add.js';
import { utcToZoned, zonedToUtc } from '../../shared/time.js';
import type { SnapEvent, Snapshot } from './context.js';
import { renderSnapshot } from './context.js';
import { parseRequests } from './parser.js';
import { planRuleRequest, resolveAction } from './resolve.js';
import { summarizeChanges } from './summary.js';

vi.mock('../gemini.js', () => ({ geminiEnabled: () => false, geminiJson: async () => null }));

const tz = 'America/New_York';
const now = new Date('2026-12-30T15:00:00Z');
const at = (date: string, time: string) => zonedToUtc(date, time, tz).toISOString();
const snapshot = (more: Partial<Snapshot> = {}): Snapshot => ({
  tz, today: '2026-12-30', now, semester: null, classes: [], allClasses: [], coursework: [], events: [], completions: [], saved: [], past: [], ...more,
});
const plain = (text: string) => text.replaceAll('\u00a0', ' ');

function shown(plans: ReturnType<typeof resolveAction>) {
  return plans.map((p) => {
    if (p.action !== 'add') return p.action;
    const start = utcToZoned(new Date(p.startsAt), tz);
    const end = utcToZoned(new Date(Date.parse(p.startsAt) + p.durationMinutes! * 60_000), tz);
    const repeat = p.repeat ? ` on ${p.repeat.weekdays.join('')} until ${p.repeat.until}` : '';
    return `${p.title}${p.location ? ` @ ${p.location}` : ''} | ${start.date} ${start.time} > ${end.date} ${end.time}${repeat} | ${plain(p.summary)}`;
  });
}
const say = (text: string, snap = snapshot()) => shown(parseRequests(text, snap.now, tz).flatMap((r) => planRuleRequest(r, snap, true)));
const gemini = (action: Partial<PlanAction>, snap = snapshot()) => shown(resolveAction({ op: 'add_event', ...action }, snap, action.said ?? ''));

const WEEK = '2027-01-04 00:00 > 2027-01-09 00:00';

describe('days with no time are one all-day event', () => {
  it.each([
    ['Im going on a ski trip for every day next week monday until friday', `Ski trip | ${WEEK} | Ski trip Jan 4–8, all day`],
    ['ski trip monday to friday next week', `Ski trip | ${WEEK} | Ski trip Jan 4–8, all day`],
    ['ski trip in Vermont jan 4 to jan 8', `Ski trip @ Vermont | ${WEEK} | Ski trip at Vermont Jan 4–8, all day`],
    ['ski trip Jan 4-8', `Ski trip | ${WEEK} | Ski trip Jan 4–8, all day`],
    ['visiting home thursday to saturday', 'Visiting home | 2026-12-31 00:00 > 2027-01-03 00:00 | Visiting home Thu–Sat, all day'],
    ['camping all weekend', 'Camping | 2027-01-02 00:00 > 2027-01-04 00:00 | Camping Sat–Sun, all day'],
    ['career fair all day friday', 'Career fair | 2027-01-01 00:00 > 2027-01-02 00:00 | Career fair Fri, all day'],
    ['all-day hackathon today', 'Hackathon | 2026-12-30 00:00 > 2026-12-31 00:00 | Hackathon today, all day'],
    ['spring break mar 13 to mar 21', 'Spring break | 2027-03-13 00:00 > 2027-03-22 00:00 | Spring break Mar 13–21, all day'],
    ['road trip jan 29 to feb 2', 'Road trip | 2027-01-29 00:00 > 2027-02-03 00:00 | Road trip Jan 29–Feb 2, all day'],
  ])('%s', (text, expected) => {
    expect(say(text)).toEqual([expected]);
  });
});

describe('days with a time are a block on each day', () => {
  it.each([
    ['ski lessons 9 to 11am every day next week', 'Ski lessons | 2027-01-03 09:00 > 2027-01-03 11:00 on 0123456 until 2027-01-09 | Ski lessons Jan 3–9 9–11am'],
    ['ski lessons monday to friday next week 9-11am', 'Ski lessons | 2027-01-04 09:00 > 2027-01-04 11:00 on 12345 until 2027-01-08 | Ski lessons Jan 4–8 9–11am'],
    ['Conference jan 5 - 7, 9am - 5pm', 'Conference | 2027-01-05 09:00 > 2027-01-05 17:00 on 234 until 2027-01-07 | Conference Jan 5–7 9am–5pm'],
  ])('%s', (text, expected) => {
    expect(say(text)).toEqual([expected]);
  });
});

describe('sentences that only mention a stretch of days keep their hour', () => {
  it.each(['Lunch with Sam next week', 'All hands meeting friday 3pm', 'dentist friday', 'call mom between monday and wednesday', 'Retreat jan 8th 5pm to jan 9th 3pm'])('%s', (text) => {
    expect(say(text)[0]).not.toContain('all day');
    expect(say(text)[0]).not.toContain(' until ');
  });
});

describe('one event that runs overnight stays one event', () => {
  it.each([
    ['lock-in 8pm friday to saturday 8am', 'Lock-in | 2027-01-01 20:00 > 2027-01-02 08:00 |'],
    ['flight 10pm friday to saturday 6am', 'Flight | 2027-01-01 22:00 > 2027-01-02 06:00 |'],
    ['hackathon 6pm friday to sunday 5pm', 'Hackathon | 2027-01-01 18:00 > 2027-01-03 17:00 |'],
  ])('%s', (text, expected) => {
    expect(say(text)[0]).toContain(expected);
  });

  it.each([{}, { endDate: '2027-01-02' }])('from Gemini with %o', (more) => {
    expect(gemini({ said: 'lock-in 8pm friday to saturday 8am', title: 'Lock-in', date: '2027-01-01', time: '20:00', durationMinutes: 720, ...more })[0])
      .toContain('Lock-in | 2027-01-01 20:00 > 2027-01-02 08:00 |');
  });

  it('but a night shift said for every day repeats', () => {
    expect(gemini({ said: 'night shift 10pm to 6am every day friday to saturday', title: 'Night shift', date: '2027-01-01', endDate: '2027-01-02', time: '22:00', durationMinutes: 480 })[0]).toContain('on 56 until 2027-01-02');
  });
});

describe('the days are the coming ones', () => {
  it.each([
    ['I\'ve got a conference friday to sunday', 'Conference | 2027-01-01 00:00 > 2027-01-04 00:00 |'],
    ['i already have a trip friday to sunday', '2027-01-01 00:00 > 2027-01-04 00:00 |'],
    ['camping all week', 'Camping | 2026-12-30 00:00 > 2027-01-03 00:00 |'],
    ['gym 7pm every day this week', 'Gym | 2026-12-30 19:00 > 2026-12-30 20:00 on 3456 until 2027-01-02 |'],
  ])('%s', (text, expected) => {
    expect(say(text)[0]).toContain(expected);
  });
});

describe('what sits next to the days', () => {
  it.each([
    ['ski trip jan 4-8 at Stowe', `Ski trip @ Stowe | ${WEEK} |`],
    ['jan 4-8 hackathon', `Hackathon | ${WEEK} |`],
    ['ski trip january 4-8, 2027', `Ski trip | ${WEEK} |`],
    ['concert all day long friday', 'Concert | 2027-01-01 00:00 > 2027-01-02 00:00 |'],
    ['ski lessons 9-11 monday to friday next week', 'Ski lessons | 2027-01-04 09:00 > 2027-01-04 11:00 on 12345 until 2027-01-08 |'],
    ['internship jan 4 to may 28 9-5', 'Internship | 2027-01-04 09:00 > 2027-01-04 17:00 on 0123456 until 2027-05-28 |'],
    ['read chapters 9-11 monday to friday next week', `Read chapters 9-11 | ${WEEK} |`],
  ])('%s', (text, expected) => {
    expect(say(text)[0]).toContain(expected);
  });

  it('leaves street numbers alone', () => {
    expect(say('dinner friday at 5th to 8th street')[0]).not.toContain('all day');
  });
});

it('names each stretch when one title is added several times', () => {
  const lines = (text: string) => {
    const snap = snapshot();
    const plans = parseRequests(text, now, tz).flatMap((r) => planRuleRequest(r, snap, true));
    const { summary, details } = summarizeChanges(plans, snap.today, tz);
    return plain([summary, ...details].join(' / '));
  };
  expect(lines('tournament all day saturday and sunday')).toContain('Sat, Sun, all day');
  expect(lines('camping jan 4 to jan 6 and camping jan 10 to jan 12')).toContain('Jan 4–6, Jan 10–12, all day');
  expect(lines('tournament all day saturday and sunday')).not.toContain('12am');
});

it('refuses an all-day event longer than a month', () => {
  expect(() => say('co-op jan 4 to jun 30')).toThrow('That’s more than 31 days, so nothing was added.');
});

describe('Gemini’s plan', () => {
  it('makes one all-day event from allDay or an endDate with no time', () => {
    const trip = { title: 'Ski trip', date: '2027-01-04', endDate: '2027-01-08' };
    const expected = [`Ski trip | ${WEEK} | Ski trip Jan 4–8, all day`];
    expect(gemini(trip)).toEqual(expected);
    expect(gemini({ ...trip, allDay: true, time: '00:00' })).toEqual(expected);
    expect(gemini({ title: 'Career fair', date: '2027-01-01', allDay: true })).toEqual(['Career fair | 2027-01-01 00:00 > 2027-01-02 00:00 | Career fair Fri, all day']);
  });

  it('reads the days from the sentence when the plan leaves them out', () => {
    expect(gemini({ said: 'ski trip monday to friday next week', title: 'Ski Trip', date: '2027-01-04' })).toEqual([`Ski Trip | ${WEEK} | Ski Trip Jan 4–8, all day`]);
  });

  it('puts a block on each day when there is a time too', () => {
    expect(gemini({ title: 'Ski lessons', date: '2027-01-04', endDate: '2027-01-08', time: '09:00', durationMinutes: 120 }))
      .toEqual(['Ski lessons | 2027-01-04 09:00 > 2027-01-04 11:00 on 12345 until 2027-01-08 | Ski lessons Jan 4–8 9–11am']);
  });

  it('keeps one long event when its length already covers the days', () => {
    expect(gemini({ title: 'Trip', date: '2027-01-04', endDate: '2027-01-06', time: '09:00', durationMinutes: 3360 })[0]).toContain('2027-01-04 09:00 > 2027-01-06 17:00 |');
  });
});

describe('an all-day event already on the calendar', () => {
  const trip = (start: string, days: number): SnapEvent => ({
    ref: 'e1', id: 'trip', title: 'Ski trip', starts_at: at(start, '00:00'), duration_minutes: days * 1440, repeat: 'once', weekdays: [], repeat_until: null,
    is_completed: false, location: 'Vermont', color: null, source: 'quick_add', is_edited: false,
  });

  it('is described to Gemini by its days', () => {
    expect(renderSnapshot(snapshot({ events: [trip('2027-01-04', 5)] }))).toContain('e1 Ski trip 2027-01-04 to 2027-01-08 all day at Vermont');
  });

  it('keeps whole days when it moves across a clock change', () => {
    const [plan] = resolveAction({ op: 'move', target: { type: 'event', ids: ['trip'] }, toDate: '2027-03-12' }, snapshot({ events: [trip('2027-01-04', 5)] }), 'x');
    expect(plan).toMatchObject({ action: 'move', set: { starts_at: at('2027-03-12', '00:00'), duration_minutes: 5 * 1440 - 60 }, before: { duration_minutes: 5 * 1440 } });
    expect(plain(plan.summary)).toBe('Moved Ski trip to Mar 12–16, all day');
  });

  it('lends the next one its place, never its midnight start or its length', () => {
    const past = [{ title: 'Ski trip', starts_at: at('2026-12-01', '00:00'), duration_minutes: 7200, location: 'Vermont', color: null }];
    expect(say('ski trip friday', snapshot({ past }))[0]).toContain('Ski trip @ Vermont | 2027-01-01 11:00 > 2027-01-01 12:00');
  });
});
