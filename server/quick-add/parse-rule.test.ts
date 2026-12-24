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
