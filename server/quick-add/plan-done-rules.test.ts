import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { normalizeTitle } from './learned-defaults.js';
import { matchClass } from './match-class.js';
import { doneFallback, normalizeWords, parseRule } from './parse-rule.js';
import { chooseDone, prepareDone, type CurrentClass, type DoneCoursework, type DoneEvent } from './plan-done.js';

// One block per general rule, on data of its own (separate from plan-done-sentences.test.ts). Clock: Thu Dec 17 2026, 9:30pm New York.
const tz = 'America/New_York';
const now = new Date('2026-12-18T02:30:00Z');
const at = (date: string, time: string) => zonedToUtc(date, time, tz).toISOString();
const klass = (id: string, name: string, patterns: [number[], string, string][]): CurrentClass => ({
  id, name, start_date: '2026-09-08', end_date: '2027-01-27', patterns: patterns.map(([weekdays, start_time, end_time]) => ({ kind: 'meeting', weekdays, start_time, end_time })),
});
const classes = [
  klass('bio', 'BIOL 1111 General Biology 1', [[[2, 5], '09:00', '10:05'], [[2], '14:00', '15:40']]),
  klass('calc', 'MATH 1341 Calculus 1 for Science and Engineering', [[[1, 3, 4], '10:30', '11:35']]),
  klass('psych', 'PSYC 1101 Foundations of Psychology', [[[1, 3], '13:00', '14:05']]),
  klass('orgo', 'CHEM 2311 Organic Chemistry 1', [[[2, 4], '08:00', '09:05']]),
  klass('la', 'MATH 2331 Linear Algebra', [[[1, 3, 4], '12:00', '13:05']]),
  klass('geol', 'GEOL 1110 Earth Systems', [[[1, 3], '15:00', '16:05']]),
  klass('film', 'ARTH 2210 Film Noir', [[[2], '18:00', '20:40']]),
];
const work = (id: string, class_id: string, kind: string, title: string, due_at: string): DoneCoursework => ({ id, class_id, kind, title, due_at, is_completed: false });
// Exams and quizzes sit outside class time (7pm): one in a class meeting takes its place, and these sentences are about
// cancelling the class itself (that case is tested in plan-done.test.ts).
const coursework = [
  work('bio:lab report 2', 'bio', 'assignment', 'Lab Report 2', at('2026-12-18', '23:59')),
  work('bio:homework 6', 'bio', 'assignment', 'Homework 6', at('2026-12-21', '23:59')),
  work('calc:quiz 2', 'calc', 'quiz', 'Quiz 2', at('2026-12-21', '19:00')),
  work('calc:lab 3', 'calc', 'assignment', 'Lab 3', at('2026-12-19', '17:00')),
  work('psych:quiz 2', 'psych', 'quiz', 'Quiz 2', at('2026-12-22', '13:00')),
  work('psych:research paper', 'psych', 'assignment', 'Research Paper', at('2026-12-23', '23:59')),
  work('orgo:final exam', 'orgo', 'exam', 'Final Exam', at('2026-12-22', '19:00')),
  work('la:final exam', 'la', 'exam', 'Final exam', at('2027-01-06', '19:00')),
  work('psych:reflection 3', 'psych', 'assignment', 'Psychology Reflection 3', at('2026-12-18', '23:59')),
  work('bio:prelab 7', 'bio', 'assignment', 'Prelab 7', at('2026-12-21', '23:59')),
  work('calc:webassign 9', 'calc', 'assignment', 'Webassign 9', at('2026-12-18', '23:59')),
  work('geol:rock lab report 3', 'geol', 'assignment', 'Rock lab report 3', at('2026-12-28', '23:59')),
  work('geol:midterm', 'geol', 'exam', 'Midterm', at('2026-12-22', '15:00')),
  work('bio:quiz 3', 'bio', 'quiz', 'Quiz 3', at('2026-12-22', '19:00')),
  work('la:vocab quiz 3', 'la', 'quiz', 'Vocab quiz 3', at('2026-12-23', '19:00')),
];
const event = (id: string, title: string, starts_at: string, more: Partial<DoneEvent> = {}): DoneEvent => ({
  id, title, starts_at, duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, is_completed: false, ...more,
});
const events = [
  event('pt', 'Physical therapy', at('2026-11-05', '17:00'), { repeat: 'weekly', weekdays: [4] }),
  event('facetime', 'Facetime with Mom', at('2026-12-20', '19:00')),
  event('book', 'Book club', at('2026-11-02', '19:00'), { repeat: 'weekly', weekdays: [1] }),
  event('chess', 'Chess club', at('2026-11-04', '19:00'), { repeat: 'weekly', weekdays: [3] }),
  event('grandma', "Grandma's birthday lunch", at('2027-01-20', '12:00')),
];

type Outcome = { outcome: 'unclear' } | { outcome: 'add'; title: string } | { outcome: 'done'; type: string; id: string; date: string } | { outcome: 'error'; message: string };
/** What the endpoint does with a sentence, minus the database (rule parser). */
function run(text: string): Outcome {
  let parsed = parseRule(text, now, tz);
  if (parsed.intent === 'done') {
    try {
      const pick = chooseDone({ ...prepareDone(text, parsed, parsed, classes, tz, now), coursework, events, completions: [] });
      return { outcome: 'done', type: pick.type, id: pick.id, date: pick.date };
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      const asAdd = e.message.startsWith('Couldn’t find') ? doneFallback(text, now, tz) : null;
      if (!asAdd) return { outcome: 'error', message: e.message };
      parsed = asAdd;
    }
  }
  const known = events.some((e) => normalizeTitle(e.title) === normalizeTitle(parsed.title));
  if (parsed.intent === 'unclear' || (!parsed.date && !parsed.time && !parsed.location && !known)) return { outcome: 'unclear' };
  return { outcome: 'add', title: parsed.title };
}
const done = (type: string, id: string, date?: string) => ({ outcome: 'done', type, id, ...(date ? { date } : {}) });
const refused = (message: RegExp) => ({ outcome: 'error', message: expect.stringMatching(message) });

describe('done rules (own sentences)', () => {
  it('1. "lab" inside a coursework name is the coursework, not a lab session', () => {
    expect(run('done with my bio lab report')).toMatchObject(done('coursework', 'bio:lab report 2'));
    expect(run('finished calc lab 3')).toMatchObject(done('coursework', 'calc:lab 3'));
    // A lab session with no coursework named is still the class.
    expect(run('cancel bio lab tuesday')).toMatchObject(done('class', 'bio', '2026-12-22'));
  });

  it('2. item words said must be in the title; a class plus its kind word alone still picks one', () => {
    expect(run('finished my bio essay')).toMatchObject(refused(/^Couldn’t find/));
    expect(run('finished my orgo problem set')).toMatchObject(refused(/^Couldn’t find/));
    expect(run('submitted my psych paper')).toMatchObject(done('coursework', 'psych:research paper'));
    expect(run('finished my bio homework')).toMatchObject(done('coursework', 'bio:homework 6'));
  });

  it('3. misspelled and shortened day and month names are read, never swapped for another day', () => {
    expect(normalizeWords('tusday wendsday thrusday weds tues febuary janurary')).toBe('tuesday wednesday thursday wednesday tuesday february january');
    expect(run('no orgo on tusday')).toMatchObject(done('class', 'orgo', '2026-12-22'));
    expect(run('cancel psych on wendsday')).toMatchObject(done('class', 'psych', '2026-12-23'));
    expect(run('skip calc weds')).toMatchObject(done('class', 'calc', '2026-12-23'));
    expect(run('calc class canceled on janurary 4')).toMatchObject(done('class', 'calc', '2027-01-04'));
    // Psych doesn't meet Tuesdays: say so, don't pick Monday.
    expect(run('cancel psych on tuseday')).toMatchObject(refused(/doesn’t meet on Tue/));
    // Real words stay: a sundae is not a Sunday.
    expect(parseRule('Sundae party friday 8pm', now, tz)).toMatchObject({ intent: 'add', title: 'Sundae party' });
  });

  it('4. done verbs survive slips', () => {
    expect(run('cnaceled psych monday')).toMatchObject(done('class', 'psych', '2026-12-21'));
    expect(run('finshed my lab report 2')).toMatchObject(done('coursework', 'bio:lab report 2'));
    expect(run('sbumitted the research paper')).toMatchObject(done('coursework', 'psych:research paper'));
    expect(run('comlpeted calc lab 3')).toMatchObject(done('coursework', 'calc:lab 3'));
    expect(parseRule('Cancer walk sunday 9am', now, tz).intent).toBe('add');
    expect(parseRule('We competed in the regatta saturday', now, tz).intent).toBe('add');
  });

  it('5. a course-code subject names its class; two classes with that subject ask which', () => {
    expect(run('cancel psyc monday')).toMatchObject(done('class', 'psych', '2026-12-21'));
    expect(run('cancel biol friday')).toMatchObject(done('class', 'bio', '2026-12-18'));
    expect(run('cancel math monday')).toMatchObject(refused(/^MATH\s1341 or MATH\s2331\? Say which one/));
    expect(matchClass('Psyc research paper due friday', classes)?.id).toBe('psych');
    expect(matchClass('math quiz friday', classes)).toBeUndefined(); // a tie names no class
  });

  it('6. student nicknames, and generic name words that tell classes apart', () => {
    expect(run('cancel orgo tuesday')).toMatchObject(done('class', 'orgo', '2026-12-22'));
    expect(run('no calc wednesday')).toMatchObject(done('class', 'calc', '2026-12-23'));
    expect(run('skip foundations of psych monday')).toMatchObject(done('class', 'psych', '2026-12-21'));
    expect(run('cancel bio friday')).toMatchObject(done('class', 'bio', '2026-12-18'));
  });

  it('7. word forms and words split or joined', () => {
    expect(run('cancel my physical therapist appt next thursday')).toMatchObject(done('event', 'pt', '2026-12-24'));
    expect(run('face time with mom canceled')).toMatchObject(done('event', 'facetime', '2026-12-20'));
    expect(run('no bookclub monday')).toMatchObject(done('event', 'book', '2026-12-21'));
  });

  it('8. "<class> off" and "off on <day>"', () => {
    expect(run('orgo lecture off on tues')).toMatchObject(done('class', 'orgo', '2026-12-22'));
    expect(run('calc is off wednesday')).toMatchObject(done('class', 'calc', '2026-12-23'));
    expect(run('Day off friday 9am')).toMatchObject({ outcome: 'add' }); // matches nothing: an event
  });

  it('9. a done word starting a capitalized name with a clock time is an add when nothing matches', () => {
    expect(run('Finished Basement tour saturday 3pm')).toMatchObject({ outcome: 'add' });
    expect(run('Cancel Culture podcast taping friday 4pm')).toMatchObject({ outcome: 'add' });
    expect(run('cancel my dentist 3pm')).toMatchObject(refused(/^Couldn’t find/));
  });

  it('10. equal full matches in different classes ask which one; a named class decides', () => {
    expect(run('done with quiz 2')).toMatchObject(refused(/^Quiz 2 \(MATH\s1341\) or Quiz 2 \(PSYC\s1101\)\? Say which one/));
    expect(run('done with calc quiz 2')).toMatchObject(done('coursework', 'calc:quiz 2'));
    expect(run('finished final exam')).toMatchObject(refused(/Say which one/));
    expect(run('finished the orgo final')).toMatchObject(done('coursework', 'orgo:final exam'));
    expect(run('done with psych quiz')).toMatchObject(done('coursework', 'psych:quiz 2'));
  });

  // Round 4.
  it('11. words that name the class are not also title words of its work', () => {
    // "Psychology Reflection 3" is due Friday, but "cancel psych friday" means the class, which doesn't meet Fridays.
    expect(run('cancel psych friday')).toMatchObject(refused(/^PSYC\s1101 doesn’t meet on Fri/));
    expect(run('cancel psychology monday')).toMatchObject(done('class', 'psych', '2026-12-21'));
    expect(run('finished my psychology reflection')).toMatchObject(done('coursework', 'psych:reflection 3'));
  });

  it('12. a match on a word many events share ("club") is not rescued by the day', () => {
    expect(run('No Stress study club wed 7pm')).toMatchObject({ outcome: 'add', title: 'No Stress study club' });
    expect(run('No Pressure open mic sat 8pm')).toMatchObject({ outcome: 'add', title: 'No Pressure open mic' });
    expect(run('no limits climbing tue 6pm')).toMatchObject({ outcome: 'add' }); // a clock time: an add, though under 4 words
    expect(run('skip chess club wednesday')).toMatchObject(done('event', 'chess', '2026-12-23'));
    // "club" alone still finds the only club, and the day still picks the occurrence.
    expect(run('skip club wednesday')).toMatchObject(done('event', 'chess', '2026-12-23'));
  });

  it('13. a subject that names none of the classes rules out items without it', () => {
    expect(run('finished my hist lab report')).toMatchObject(refused(/^Couldn’t find/));
    expect(run('done with econ quiz 2')).toMatchObject(refused(/^Couldn’t find/));
  });

  it('14. "pre lab" and "pre-lab" are the Prelab, not a lab session', () => {
    expect(run('finished the pre lab for bio')).toMatchObject(done('coursework', 'bio:prelab 7'));
    expect(run('done with bio pre-lab')).toMatchObject(done('coursework', 'bio:prelab 7'));
  });

  it('15. turned/handed in slips are done verbs; titles keep the words typed', () => {
    expect(run('turnd in my research paper')).toMatchObject(done('coursework', 'psych:research paper'));
    expect(run('handd in bio homework')).toMatchObject(done('coursework', 'bio:homework 6'));
    expect(run('Completely Kids fundraiser sat 9am')).toMatchObject({ outcome: 'add', title: 'Completely Kids fundraiser' });
    expect(run('Tuned Up bike clinic fri 8pm')).toMatchObject({ outcome: 'add', title: 'Tuned Up bike clinic' });
    expect(run('Finsihed Basement tour sat 3pm')).toMatchObject({ outcome: 'add', title: 'Finsihed Basement tour' }); // read as "finished", saved as typed
  });

  it('16. a number in the class name is neither a day nor an item number', () => {
    expect(run('cancel calc 1 jan 4')).toMatchObject(done('class', 'calc', '2027-01-04'));
    expect(run('finished the calc 1 webassign')).toMatchObject(done('coursework', 'calc:webassign 9'));
    expect(run('done with the calc i quiz')).not.toMatchObject({ outcome: 'done', type: 'class' });
    expect(run('done with the calc 1 quiz')).toMatchObject(done('coursework', 'calc:quiz 2'));
    // "calc 2" is not Calculus 1.
    expect(run('cancel calc 2 monday')).toMatchObject({ outcome: 'error' });
    expect(matchClass('calc ii homework due friday', classes)).toBeUndefined();
    expect(matchClass('calc quiz 3/4', classes)?.id).toBe('calc'); // a date, not a class number
  });

  it('17. typos of a course-code subject or a nickname', () => {
    expect(run('cancel pscyh monday')).toMatchObject(done('class', 'psych', '2026-12-21'));
    expect(run('cancel bioll tuesday')).toMatchObject(done('class', 'bio', '2026-12-22'));
  });

  it('18. one misspelled distinctive word is enough for a unique item', () => {
    expect(run('finshed webasign')).toMatchObject(done('coursework', 'calc:webassign 9'));
    expect(run('done with my refelction')).toMatchObject(done('coursework', 'psych:reflection 3'));
  });

  it('19. a weekly event with no day is its next occurrence; a bare command asks what', () => {
    // Thursday's session ended at 6pm: the next one.
    expect(run('cancel physical therapy')).toMatchObject(done('event', 'pt', '2026-12-24'));
    expect(run('physical therapy was canceled')).toMatchObject(done('event', 'pt', '2026-12-17'));
    expect(run('cancel')).toMatchObject(refused(/^Say what to mark done/));
    expect(run('mark it as done')).toMatchObject(refused(/^Say what to mark done/));
  });

  // Round 5.
  it('20. the first 3+ letters of a course-code subject, or a short name word said exactly, name the class', () => {
    expect(run('cancel geo monday')).toMatchObject(done('class', 'geol', '2026-12-21'));
    expect(run('cancel film tuesday')).toMatchObject(done('class', 'film', '2026-12-22'));
    expect(matchClass('film noir essay due friday', classes)?.id).toBe('film');
  });

  it('21. a class-cancel sentence never marks coursework due another day', () => {
    // Rock lab report 3 is due the 28th; these are all about the GEOL meeting.
    expect(run('cancel geo lab monday')).toMatchObject(done('class', 'geol', '2026-12-21'));
    expect(run('we dont have geol on wednesday')).toMatchObject(done('class', 'geol', '2026-12-23'));
    expect(run('earth systems was cancelled last monday')).toMatchObject(done('class', 'geol', '2026-12-14'));
    // With a work cue it is the coursework.
    expect(run('finished the geo lab report')).toMatchObject(done('coursework', 'geol:rock lab report 3'));
  });

  it('22. a kind said outright rules out work of another kind', () => {
    expect(run('cancel my geo midterm')).toMatchObject(done('coursework', 'geol:midterm'));
    expect(run('done with my geo quiz')).toMatchObject(refused(/^Couldn’t find/)); // never the lab report
    expect(run('submitted the geo hw')).toMatchObject(done('coursework', 'geol:rock lab report 3'));
  });

  it('23. a title that is only a kind word, said in full', () => {
    expect(run('finished the midterm')).toMatchObject(done('coursework', 'geol:midterm'));
    expect(run('done with my midterm')).toMatchObject(done('coursework', 'geol:midterm'));
  });

  it('24. nothing said tells two items apart: ask', () => {
    expect(run('done with quiz 3')).toMatchObject(refused(/^Quiz 3 \(BIOL\s1111\) or Vocab quiz 3 \(MATH\s2331\)\? Say which one/));
    expect(run('done with vocab quiz 3')).toMatchObject(done('coursework', 'la:vocab quiz 3'));
  });

  it('25. an event named well but not on the day said is not added instead', () => {
    expect(run('skip chess club friday')).toMatchObject(refused(/^Chess club isn’t on Fri, Dec 18, so nothing was marked done\.$/));
    expect(run('cancel chess club saturday')).toMatchObject(refused(/^Chess club isn’t on Sat/));
  });

  it('26. with no day, one-off events weeks ahead count; another name word is another event', () => {
    expect(run('cancel grandmas birthday lunch')).toMatchObject(done('event', 'grandma', '2027-01-20'));
    expect(run('cancel grandma bday lunch')).toMatchObject(done('event', 'grandma', '2027-01-20'));
    expect(run('cancel my aunts birthday lunch')).toMatchObject(refused(/^Couldn’t find/));
  });

  it('27. a class number the name lacks is another class', () => {
    expect(run('cancel earth systems 2 monday')).not.toMatchObject({ outcome: 'done', type: 'class' });
    expect(matchClass('cancel geol 2 class', classes)).toBeUndefined();
  });

  it('28. "night" after a name stays in the title and the stated day wins', () => {
    expect(parseRule('Open Mic night wed 8pm', now, tz)).toMatchObject({ intent: 'add', title: 'Open Mic night', date: '2026-12-23', time: '20:00' });
    expect(parseRule('Board game nights saturday', now, tz)).toMatchObject({ title: 'Board game nights', date: '2026-12-19' });
    expect(parseRule('dinner friday night', now, tz)).toMatchObject({ title: 'Dinner', date: '2026-12-18' });
  });
});
