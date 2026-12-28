import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { answerPlan, answerQuery } from './answer.js';
import { countQuestions, hangsOnAnswer, setQuestionAside } from './asks.js';
import { readQuestion } from './read-question.js';
import type { SnapClass, SnapCompletion, SnapEvent, Snapshot, SnapWork } from './context.js';

const tz = 'America/New_York';
const at = (date: string, time: string, zone = tz) => zonedToUtc(date, time, zone).toISOString();
const klass = (id: string, name: string, meetings: [number[], string, string][], location: string | null = null): SnapClass => ({
  id, ref: id, name, color: '#2563eb', location, start_date: '2027-01-04', end_date: '2027-04-28',
  patterns: meetings.map(([weekdays, start_time, end_time]) => ({ kind: 'meeting', weekdays, start_time, end_time })),
});
const event = (id: string, title: string, starts_at: string, more: Partial<SnapEvent> = {}): SnapEvent => ({
  id, ref: id, title, starts_at, duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, is_completed: false, location: null, color: null,
  notes: null, source: 'manual', is_edited: false, ...more,
});
const work = (id: string, class_id: string, title: string, due_at: string, more: Partial<SnapWork> = {}): SnapWork => ({
  id, ref: id, title, kind: 'assignment', class_id, due_at, is_completed: false, progress: null, details: null, source: 'manual', is_edited: false, duration_minutes: null, ...more,
});
const done = (id: string, more: Partial<SnapCompletion>): SnapCompletion => ({ id, class_id: null, event_id: null, occurrence_date: '', occurrence_time: null, ...more });

const classes = [
  klass('ood', 'CS 3500 Object-Oriented Design', [[[2, 5], '13:35:00', '15:15:00']], 'West Village H 108'),
  klass('diff', 'MATH 2341 Differential Equations', [[[1, 3, 4], '11:45:00', '12:50:00']]),
  klass('phys', 'PHYS 1151 Physics for Engineering 1', [[[1, 3, 4], '08:00:00', '09:05:00']], 'Hayden 201'),
];
const base: Snapshot = {
  tz, today: '2027-01-12', now: new Date(at('2027-01-12', '10:15')), semester: { start_date: '2027-01-04', end_date: '2027-04-28' },
  classes, allClasses: classes,
  coursework: [
    work('hw4', 'diff', 'HW 4', at('2027-01-15', '23:59')),
    work('hw3', 'diff', 'HW 3', at('2027-01-13', '23:59'), { is_completed: true }),
    work('essay', 'ood', 'Design essay', at('2027-01-13', '17:00')),
    work('mid', 'phys', 'Midterm 1', at('2027-01-21', '08:00'), { kind: 'exam', duration_minutes: 65 }),
    work('dmid', 'diff', 'Midterm', at('2027-02-03', '18:00'), { kind: 'exam', duration_minutes: 90 }),
  ],
  events: [
    event('dentist', 'Dentist', at('2027-01-13', '15:00'), { location: 'Snell' }),
    event('old', 'Haircut', at('2026-12-10', '15:00')),
    event('soccer', 'Club soccer', at('2027-01-05', '21:00'), { repeat: 'weekly', weekdays: [2, 4], duration_minutes: 90, color: '#ea580c' }),
    event('trip', 'Ski trip', at('2027-01-16', '09:00'), { duration_minutes: 60 * 32 }),
    event('off', 'Yoga', at('2027-01-15', '10:00'), { is_completed: true }),
  ],
  completions: [done('x', { class_id: 'phys', occurrence_date: '2027-01-13', occurrence_time: '08:00:00' })],
  saved: [], past: [],
};

const ask = (text: string, snap: Snapshot = base) => {
  const query = readQuestion(text, snap);
  if (!query || query instanceof HttpError) throw query ?? new Error(`not read: ${text}`);
  const answered = answerQuery(query, snap);
  if (!answered) throw new Error(`no answer: ${text}`);
  const plain = (t: string) => t.replaceAll('\u00a0', ' ');
  return { ...answered, summary: plain(answered.summary), body: plain(answered.body), titles: answered.days.flatMap((d) => d.items.map((i) => i.title)) };
};

describe('answerQuestion', () => {
  it.each([
    ['what do i have tomorrow', 'Tomorrow: MATH 2341 11:45am, Dentist 3pm, Design essay due 5pm'],
    ['whats on thrusday', 'Thursday: PHYS 1151 8am, MATH 2341 11:45am, Club soccer 9pm'],
    ['whats on thursday', 'Thursday: PHYS 1151 8am, MATH 2341 11:45am, Club soccer 9pm'],
    ['anything saturday?', 'Saturday: Ski trip 9am'],
    ['do i have anything sunday', 'Sunday: Ski trip until 5pm'],
    ['what do i have on jan 18', 'Monday: PHYS 1151 8am, MATH 2341 11:45am'],
    ['what do i have on jan 24', 'Nothing on Sun, Jan 24.'],
    ['what am i doing this weekend', 'This weekend: Ski trip Sat 9am'],
    ['do i have class monday', 'Monday: PHYS 1151 8am, MATH 2341 11:45am'],
    ['do i have class saturday', 'No classes on Saturday.'],
    ['do i have anything tmrw night', 'Nothing tomorrow night.'],
    ['do i have anything tonight', 'Tonight: Club soccer 9pm'],
    ['what do i have going on this weekend', 'This weekend: Ski trip Sat 9am'],
    ['what do i have going on thursday morning', 'Thursday morning: PHYS 1151 8am, MATH 2341 11:45am'],
    ['whats going on tomorrow', 'Tomorrow: MATH 2341 11:45am, Dentist 3pm, Design essay due 5pm'],
    ['what do i have thursday morning', 'Thursday morning: PHYS 1151 8am, MATH 2341 11:45am'],
    ['do i have anything between 2 and 4 thursday', 'Nothing on Thursday 2–4pm.'],
    ['do i have anything between 11 and 1 thursday', 'Thursday 11am–1pm: MATH 2341 11:45am'],
    ['do i have anything after 3 tomorrow', 'Tomorrow after 3pm: Dentist 3pm, Design essay due 5pm'],
    ['whats next', 'Next: CS 3500 today 1:35–3:15pm'],
    ['when is my next exam', 'Next: Midterm 1 Thu, Jan 21 8–9:05am'],
    ['whats my next class', 'Next: CS 3500 today 1:35–3:15pm'],
    ['whats due this week', 'Due this week: Design essay tomorrow 5pm, HW 4 Fri'],
    ['what homework do i have', 'Due in the next 7 days: Design essay tomorrow 5pm, HW 4 Fri'],
    ['anything due friday', 'Due Friday: HW 4'],
    ['anything due monday', 'Nothing due on Monday.'],
    ['whats due for diff eq this week', 'Due this week: HW 4 Fri'],
    ['do i have any exams this week', 'No exams this week.'],
    ['do i have any exams', 'Exams coming up: Midterm 1 Thu, Jan 21 8am, Midterm Wed, Feb 3 6pm'],
    ['when is my dentist', 'Dentist: tomorrow 3–4pm at Snell'],
    ['when is my dentist appointment', 'Dentist: tomorrow 3–4pm at Snell'],
    ['whens the diff eq midterm', 'Midterm: Wed, Feb 3 6–7:30pm'],
    ['when is my midterm', 'Midterm 1: Thu, Jan 21 8–9:05am at Hayden 201'],
    ['when is hw 4 due', 'HW 4: due Fri 11:59pm'],
    ['what time is physics thursday', 'PHYS 1151: Thu 8–9:05am at Hayden 201'],
    ['when is physics', 'PHYS 1151: Thu 8–9:05am at Hayden 201'],
    ['what time is physics tomorrow', 'PHYS 1151 is canceled tomorrow.'],
    ['what time is physics jan 21', 'Midterm 1 Thu, Jan 21 8–9:05am, in place of class'],
    ['when is my haircut', 'Haircut: last one was Thu, Dec 10, 2026 3–4pm'],
    ['when is my yoga', 'Yoga is canceled on Friday.'],
    ['where is my ood class', 'CS 3500: West Village H 108, today 1:35–3:15pm'],
    ['where is club soccer', 'Club soccer: no place saved, today 9–10:30pm'],
    ['do i have physics friday', 'No PHYS 1151 on Friday. Next: PHYS 1151 Thu 8–9:05am'],
    ['is ood canceled friday?', 'CS 3500: Fri 1:35–3:15pm at West Village H 108'],
    ['am i free friday at 3', 'Not free Friday at 3pm: CS 3500 1:35pm'],
    ['am i free friday at 5', 'Free Friday at 5pm'],
    ['am i free thursday at 10', 'Free Thursday at 10am, until MATH 2341 11:45am'],
    ['am i free tomorrow at 8', 'Free tomorrow at 8am, until MATH 2341 11:45am'],
    ['am i free at 3', 'Not free today at 3pm: CS 3500 1:35pm'],
    ['am i free at 9am', 'Free tomorrow at 9am, until MATH 2341 11:45am'],
    ['am i free tomorrow', 'Tomorrow: free after 4pm'],
    ['am i free friday', 'Friday: free after 3:15pm'],
    ['am i free thursday', 'Thursday: PHYS 1151 8am, MATH 2341 11:45am, Club soccer 9pm'],
    ['am i free jan 24', 'Free Sun, Jan 24'],
    ['am i free between 1 and 3 friday', 'Not free Friday 1–3pm: CS 3500 1:35pm'],
    ['am i free right now', 'Free right now, until CS 3500 1:35pm'],
    ['anything due by thursday', 'Due by Thursday: Design essay tomorrow 5pm'],
    ['whats due by friday', 'Due by Friday: Design essay tomorrow 5pm, HW 4 Fri'],
    ['what do i have to turn in by friday', 'Due by Friday: Design essay tomorrow 5pm, HW 4 Fri'],
    ['what do i have until friday', 'Until Friday: CS 3500 today 1:35pm, Club soccer today 9pm'],
    ['whats due from now til friday', 'Due Jan 12–15: Design essay tomorrow 5pm, HW 4 Fri'],
    ['what do i have between now and friday', 'Jan 12–15: CS 3500 today 1:35pm, Club soccer today 9pm'],
    ['whats due before friday', 'Due before Friday: Design essay tomorrow 5pm'],
    ['whats due after friday', 'Due Jan 16–22: Midterm 1 Thu, Jan 21 8am'],
    ['whats due by the end of the week', 'Due by the end of the week: Design essay tomorrow 5pm, HW 4 Fri'],
    ['what do i have monday through wednesday', 'Jan 18–20: PHYS 1151 Mon 8am, MATH 2341 Mon 11:45am, CS 3500 Tue, Jan 19 1:35pm'],
    ['what do i have in march', 'In March: PHYS 1151 Mon, Mar 1 8am, MATH 2341 Mon, Mar 1 11:45am'],
    ['what do i have in 3 days', 'Friday: CS 3500 1:35pm, HW 4 due'],
    ['what do i have in two weeks', 'Tue, Jan 26: CS 3500 1:35pm, Club soccer 9pm'],
    ['do i have any exams in february', 'Exams in February: Midterm Wed, Feb 3 6pm'],
    ['do i have any exams in march', 'No exams in March.'],
    ['any exams this semester', 'Exams this semester: Midterm 1 Thu, Jan 21 8am, Midterm Wed, Feb 3 6pm'],
    ['what did i have in december', 'In December 2026: Haircut Thu, Dec 10, 2026 3pm'],
    ['am i free tomorrow afternoon', 'Not free tomorrow afternoon: MATH 2341 11:45am, Dentist 3pm'],
    ['am i free thursday at 2 for coffee', 'Free Thursday at 2pm, until Club soccer 9pm'],
    ['am i free tomorrow at 2 for coffee', 'Free tomorrow at 2pm, until Dentist 3pm'],
    ['am i free friday at 3 with sam', 'Not free Friday at 3pm: CS 3500 1:35pm'],
    ['when is my last class friday', 'Friday: CS 3500 1:35pm'],
    ['when is my last class thursday', 'Thursday: MATH 2341 11:45am'],
    ['when is my first class tomorrow', 'Tomorrow: MATH 2341 11:45am'],
    ['do i have anything the week after next', 'Jan 24–30: PHYS 1151 Mon, Jan 25 8am, MATH 2341 Mon, Jan 25 11:45am'],
    ['what do i have later', 'The rest of the day: CS 3500 1:35pm, Club soccer 9pm'],
    ['whats due by 5 tomorrow', 'Due tomorrow by 5pm: Design essay 5pm'],
    ['whats due tomorrow by 5pm', 'Due tomorrow by 5pm: Design essay 5pm'],
    ['whats due before 5 tomorrow', 'Nothing due tomorrow before 5pm.'],
    ['whats due tomorrow from 3 to 5', 'Due tomorrow 3–5pm: Design essay 5pm'],
    ['is my essay due by 5 tomorrow', 'Design essay: due tomorrow 5pm, not done yet'],
    ['will i be free friday at 2', 'Not free Friday at 2pm: CS 3500 1:35pm'],
    ['would i be free thursday at 9pm', 'Not free Thursday at 9pm: Club soccer 9pm'],
    ['which class is at 8 thursday', 'Thursday at 8am: PHYS 1151 8am'],
    ['do i need to be anywhere tomorrow at 3', 'Not free tomorrow at 3pm: Dentist 3pm'],
    ['any exams before february', 'Exams before February: Midterm 1 Thu, Jan 21 8am'],
    ['any exams by the end of january', 'Exams by the end of January: Midterm 1 Thu, Jan 21 8am'],
    ['any events next weekend', 'Nothing next weekend.'],
    ['got class tomorrow?', 'Tomorrow: MATH 2341 11:45am'],
    ['class tomorrow?', 'Tomorrow: MATH 2341 11:45am'],
    ['exam next week?', 'Exams next week: Midterm 1 Thu, Jan 21 8am'],
    ['hw due friday?', 'Due Friday: HW 4'],
    ['physics thursday?', 'PHYS 1151: Thu 8–9:05am at Hayden 201'],
    ['whats due in the next week', 'Due in the next 7 days: Design essay tomorrow 5pm, HW 4 Fri'],
    ['whats due over the next week', 'Due in the next 7 days: Design essay tomorrow 5pm, HW 4 Fri'],
    ['what do i have in the next week', 'In the next 7 days: CS 3500 today 1:35pm, Club soccer today 9pm'],
    ['is physics canceled this week', 'PHYS 1151 is canceled tomorrow.'],
    ['am i free tonight before 9', 'Free today before 9pm'],
    ['is yoga canceled', 'Yoga is canceled on Friday.'],
    ['is physics canceled', 'PHYS 1151 is canceled tomorrow.'],
    ['is hw 4 done', 'HW 4: due Fri 11:59pm, not done yet'],
    ['is hw 3 done', 'HW 3 is marked done.'],
    ['is my dentist friday', 'No Dentist on Friday. Next: Dentist tomorrow 3–4pm'],
    ['is physics tomorrow', 'PHYS 1151 is canceled tomorrow.'],
    ['does ood meet friday', 'CS 3500: Fri 1:35–3:15pm at West Village H 108'],
    ['am i free all day friday', 'Friday: free after 3:15pm'],
    ['how busy am i friday', 'Friday: free after 3:15pm'],
    ['hows friday', 'Friday: CS 3500 1:35pm, HW 4 due'],
    ['was i free friday', 'Fri, Jan 8: free after 3:15pm'],
    ['when is my next physics class', 'Next: PHYS 1151 Thu 8–9:05am'],
    ['when is my next math exam', 'Next: Midterm Wed, Feb 3 6–7:30pm'],
    ['when is my next dentist appointment', 'Next: Dentist tomorrow 3–4pm'],
    ['where is my next class', 'CS 3500: West Village H 108, today 1:35–3:15pm'],
  ])('%s', (text, summary) => {
    expect(ask(text).summary).toBe(summary);
  });

  it.each([
    'do i have anything before class tomorrow', 'am i free tomorrow after class', 'what do i have friday at 3 with sam', 'when is the final', 'when is my final exam', 'when is my physics final',
    'what do i have friday after next', 'am i free friday at 3 or 5', 'what do i have during spring break', 'whats due by friday at 5', 'do i have a piano lesson friday', 'do i have work friday',
    'is there a club meeting friday 5pm', 'whats due friday or later', 'what do i have tomorrow besides class', 'do i have anything in 2028', 'what do i have jan 5 2029', 'what did i have on june 1 2026', 'am i free june 3 2028', 'when am i done tomorrow',
  ])('never guesses at “%s”', (text) => {
    expect(() => ask(text)).toThrow();
    expect(countQuestions(text, base)).toBe(1);
  });

  it('counts what is overdue when asked what’s due, but not for a day', () => {
    const late = { ...base, coursework: [...base.coursework, work('late', 'ood', 'Lab writeup', at('2027-01-08', '23:59'))] };
    expect(ask('whats due', late)).toMatchObject({ summary: 'Due in the next 7 days: Lab writeup overdue, Design essay tomorrow 5pm, HW 4 Fri', lead: '1 overdue.' });
    expect(ask('whats due friday', late).summary).toBe('Due Friday: HW 4');
  });

  it('never calls a passed time free', () => {
    const night = { ...base, now: new Date(at('2027-01-12', '22:00')) };
    expect(ask('am i free at 8', night).summary).toBe('Free tomorrow at 8am, until MATH 2341 11:45am');
    expect(() => ask('am i free today at 8', night)).toThrow('Today at 8pm has already passed.');
    expect(ask('am i free right now', night).heading).toBe('Not free right now');
  });

  it('refuses a question another request hangs on, and keeps an add beside a question', () => {
    expect(hangsOnAnswer('do i have anything friday? if not add gym at 5')).toBe(true);
    expect(hangsOnAnswer('am i free friday at 3 if so add lunch with sam')).toBe(true);
    expect(hangsOnAnswer('see if im free friday')).toBe(false);
    expect(setQuestionAside('dentist fri 3pm, when is my physics exam?')).toEqual({ rest: 'dentist fri 3pm', question: 'when is my physics exam?' });
  });

  it('refuses in a few words when the thing asked about isn’t on the calendar', () => {
    expect(() => ask('when is my piano lesson')).toThrow('Couldn’t find piano lesson on your calendar.');
  });

  it('gives each row its color, time, details and a link that opens it', () => {
    const { days } = ask('what do i have tomorrow');
    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({ date: '2027-01-13', label: null });
    expect(days[0].items).toEqual([
      { title: 'MATH 2341 Differential Equations', time: '11:45am', detail: 'until 12:50pm', color: '#2563eb', isDone: false, url: `/?view=day&date=2027-01-13&open=class:diff:${at('2027-01-13', '11:45')}` },
      { title: 'Dentist', time: '3pm', detail: 'until 4pm, Snell', color: null, isDone: false, url: '/?view=day&date=2027-01-13&open=event:dentist:2027-01-13' },
      { title: 'Design essay', time: '5pm', detail: 'Assignment due, CS\u00a03500', color: '#2563eb', isDone: false, url: '/?view=day&date=2027-01-13&open=coursework:essay' },
    ]);
  });

  it('names the day a longer event ends', () => {
    expect(ask('anything saturday?').days[0].items[0].detail).toBe('until Sun 5pm');
  });

  it('lists several days under their own names', () => {
    const { days, heading } = ask('whats due this week');
    expect(heading).toBe('Due this week');
    expect(days.map((d) => [d.label, d.items.map((i) => i.title)])).toEqual([['Tomorrow', ['Design essay']], ['Friday', ['HW 4']]]);
    expect(ask('what do i have thursday and friday').days.map((d) => d.label)).toEqual(['Thursday', 'Friday']);
  });

  it('leaves out what is over today, and says so when nothing is left', () => {
    const evening = { ...base, now: new Date(at('2027-01-12', '23:00')) };
    expect(ask('what do i have today', evening).summary).toBe('Nothing left today.');
    expect(ask('what do i have today').titles).toEqual(['CS 3500 Object-Oriented Design', 'Club soccer']);
  });

  it('shows what was done when it asks about a day gone by', () => {
    const later = { ...base, today: '2027-01-14', now: new Date(at('2027-01-14', '09:30')) };
    expect(ask('what did i have yesterday', later).titles).toContain('PHYS 1151 Physics for Engineering 1');
    expect(ask('what did i have wednesday', later).titles).toContain('Dentist');
  });

  it('fits a full day into the push: a title, then three lines and how many are left', () => {
    const full = { ...base, classes: [], allClasses: [], coursework: [], completions: [], events: Array.from({ length: 14 }, (_, i) => event(`e${i}`, `A rather long meeting name ${i + 1}`, at('2027-01-13', `${String(i + 8).padStart(2, '0')}:00`))) };
    const { summary, body } = ask('what do i have tomorrow', full);
    expect(summary).toBe('Tomorrow: A rather long meeting name 1 8am, A rather long meeting name 2 9am');
    expect(summary.length).toBeLessThanOrEqual(80);
    expect(body.split('\n')).toHaveLength(3);
    expect(body).toMatch(/\+9 more$/);
    expect(ask('what do i have tomorrow').body).toBe('');
  });

  it('cuts a very long title', () => {
    const long = { ...base, classes: [], allClasses: [], coursework: [], events: [event('l', 'Interdisciplinary symposium on the ethics of autonomous vehicles in cities', at('2027-01-13', '15:00'))] };
    expect(ask('what do i have tomorrow', long).summary).toBe('Tomorrow: Interdisciplinary symposium on the… 3pm');
  });

  it('keeps 11:59pm work on its own day, in the user’s zone', () => {
    const tokyo = { ...base, tz: 'Asia/Tokyo', today: '2027-01-12', now: new Date(at('2027-01-12', '10:00', 'Asia/Tokyo')), classes: [], allClasses: [], events: [], completions: [], coursework: [work('w', 'none', 'Report', at('2027-01-13', '23:59', 'Asia/Tokyo'))] };
    expect(ask('whats due tomorrow', tokyo).summary).toBe('Due tomorrow: Report');
    expect(ask('whats due thursday', tokyo).summary).toBe('Nothing due on Thursday.');
  });

  it('keeps the clock time over a daylight-saving change', () => {
    const march = { ...base, today: '2027-03-12', now: new Date(at('2027-03-12', '10:00')) };
    expect(ask('am i free monday at 11:50', march).summary).toBe('Not free Monday at 11:50am: MATH 2341 11:45am');
    expect(ask('do i have anything sunday between 1am and 4am', { ...march, events: [event('n', 'Night bus', at('2027-03-14', '03:30'))] }).summary).toBe('Sunday 1–4am: Night bus 3:30am');
  });
});

describe('answerPlan', () => {
  const plan = (action: object) => {
    const answer = answerPlan({ op: 'answer', ...action }, base);
    return { ...answer, summary: answer.summary.replaceAll('\u00a0', ' ') };
  };
  it('writes the answer from the calendar, whatever Gemini was asked', () => {
    expect(plan({ ask: 'due', date: '2027-01-12', toDate: '2027-01-15' }).days.flatMap((d) => d.items.map((i) => i.title))).toEqual(['Design essay', 'HW 4']);
    expect(plan({ ask: 'when', target: { type: 'event', ids: ['dentist'], words: 'teeth guy' } }).summary).toBe('Dentist: tomorrow 3–4pm at Snell');
    expect(plan({ ask: 'free', date: '2027-01-15', time: '15:00' }).summary).toBe('Not free Friday at 3pm: CS 3500 1:35pm');
    expect(plan({ ask: 'free', date: '2027-01-14', time: '14:00', toTime: '16:00' }).summary).toBe('Free Thursday 2–4pm');
    expect(plan({ ask: 'agenda', date: '2027-01-16' }).summary).toBe('Saturday: Ski trip 9am');
  });
  it('refuses a stretch too long to look up instead of shortening it', () => {
    expect(() => plan({ ask: 'due', date: '2026-03-01', toDate: '2027-08-30' })).toThrow();
    expect(() => plan({ ask: 'agenda', date: '2026-02-01' })).toThrow('too far away');
    expect(plan({ ask: 'due', date: '2027-01-12', toDate: '2027-08-30' }).days.flatMap((d) => d.items.map((i) => i.title))).toContain('Midterm');
    expect(plan({ ask: 'agenda', date: '2027-01-14', target: { type: 'class', ids: ['diff'], words: 'math' } }).summary).toBe('Thursday: MATH 2341 11:45am');
  });
  it('counts work due right as a range ends', () => {
    expect(plan({ ask: 'due', date: '2027-01-13', time: '12:00', toTime: '17:00' }).summary).toBe('Due tomorrow noon–5pm: Design essay 5pm');
  });
  it('refuses when Gemini gives nothing to look up', () => {
    expect(() => plan({})).toThrow('can’t answer');
    expect(() => plan({ ask: 'when', target: { type: 'event', ids: [], words: 'piano' } })).toThrow('Couldn’t find piano');
  });
});
