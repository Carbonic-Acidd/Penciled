import { describe, expect, it, vi } from 'vitest';
import { zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { matchClass } from './match-class.js';
import { doneFallback } from './parse-rule.js';
import { parseRequests } from './parser.js';
import { chooseMany, prepareDone, type CurrentClass, type DoneCoursework, type DoneEvent } from './plan-done.js';

vi.mock('../gemini.js', () => ({ geminiEnabled: () => false, geminiJson: async () => null }));

const tz = 'America/New_York';
const now = new Date('2026-12-10T15:00:00Z');
const at = (date: string, time: string) => zonedToUtc(date, time, tz).toISOString();
const klass = (id: string, name: string, patterns: [number[], string, string][]): CurrentClass => ({
  id, name, start_date: '2026-09-08', end_date: '2027-01-30', patterns: patterns.map(([weekdays, start_time, end_time]) => ({ kind: 'meeting', weekdays, start_time, end_time })),
});
const classes = [
  klass('deq', 'MATH 2341 Differential Equations and Linear Algebra', [[[1, 3, 4], '08:00', '09:05']]),
  klass('stat', 'CIVE 2221 Statics', [[[2, 5], '09:50', '11:30']]),
  klass('phys', 'PHYS 1151 Physics for Engineering', [[[1, 3, 4], '13:35', '14:40'], [[2], '16:00', '17:40']]),
  klass('cs', 'CS 3500 Object-Oriented Design', [[[1, 4], '11:45', '13:25'], [[3], '14:50', '16:30']]),
  klass('la', 'MATH 2331 Linear Algebra', [[[1, 3, 4], '10:30', '11:35']]),
];
const work = (id: string, class_id: string, kind: string, due: string): DoneCoursework => ({ id, class_id, kind, title: id, due_at: at(due, '23:59'), is_completed: false });
const coursework = [work('Homework 9', 'stat', 'assignment', '2026-12-15'), work('Lab Report 3', 'phys', 'assignment', '2026-12-11'), work('Problem Set 7', 'deq', 'assignment', '2026-12-14')];
const events: DoneEvent[] = [
  { id: 'barkada', title: 'Barkada practice', starts_at: at('2026-11-17', '20:00'), duration_minutes: 90, repeat: 'weekly', weekdays: [2, 6], repeat_until: '2027-01-16', is_completed: false },
  { id: 'dentist', title: 'Dentist', starts_at: at('2026-12-15', '10:00'), duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, is_completed: false },
];

async function run(text: string): Promise<string[]> {
  const requests = parseRequests(text, now, tz, classes.map(({ id, name }) => ({ id, name })));
  const out: string[] = [];
  for (const { said, parsed: first, rule } of requests) {
    let parsed = first;
    if (parsed.intent === 'unclear') {
      out.push('unclear');
      continue;
    }
    if (parsed.intent === 'done') {
      try {
        const picks = chooseMany({ ...prepareDone(said, parsed, rule, classes, tz, now), coursework, events, completions: [] });
        out.push(...picks.map((p) => (p.type === 'coursework' ? `done ${p.id}` : `${p.type} ${p.id} ${p.date}`)));
        continue;
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        const asAdd = e.message.startsWith('Couldn’t find') ? doneFallback(said, now, tz) : null;
        if (!asAdd) {
          out.push(`refused ${e.message}`);
          continue;
        }
        parsed = asAdd;
      }
    }
    const cls = matchClass(said, classes);
    out.push(parsed.kind !== 'event' && cls ? `${parsed.kind} ${cls.id} ${parsed.date}` : `add ${parsed.title} ${parsed.date} ${parsed.time}${parsed.location ? ` @ ${parsed.location}` : ''}`);
  }
  return out;
}

const T: [string, (string | RegExp)[]][] = [
  ['cancle all my diff eq clases for the week of the 17th', ['class deq 2026-12-14', 'class deq 2026-12-16', 'class deq 2026-12-17']],
  ['cancel diff eq monday and add dentist tue 3pm', ['class deq 2026-12-14', 'add Dentist 2026-12-15 15:00']],
  ['can sell my statics class tmrw', ['class stat 2026-12-11']],
  ['no classes friday', ['class stat 2026-12-11']],
  ['cancel all my classes tomorrow', ['class stat 2026-12-11']],
  ['skip barkada this weekend', ['event barkada 2026-12-12']],
  ['skip barkada next week', ['event barkada 2026-12-15', 'event barkada 2026-12-19']],
  ['diff eq is canceled mon thru wed next week', ['class deq 2026-12-14', 'class deq 2026-12-16']],
  ['cancel physics the rest of the week', ['class phys 2026-12-10']],
  ['finished statics hw and physics lab report', ['done Homework 9', 'done Lab Report 3']],
  ['cancel diff eq and physics monday', ['class deq 2026-12-14', 'class phys 2026-12-14']],
  ['dentist tue 3pm and lunch w sam fri noon', ['add Dentist 2026-12-15 15:00', 'add Lunch w sam 2026-12-11 12:00']],
  ['lunch with Sam and Alex friday noon', ['add Lunch with Sam and Alex 2026-12-11 12:00']],
  ['mac and cheese night thu 7pm', ['add Mac and cheese night 2026-12-10 19:00']],
  ['gym monday 4pm and wednesday 6pm', ['add Gym 2026-12-14 16:00', 'add Gym 2026-12-16 18:00']],
  ['cancel my lin alg lectures for the week of jan 4', ['class la 2027-01-04', 'class la 2027-01-06', 'class la 2027-01-07']],
  ['no ood all next week', ['class cs 2026-12-14', 'class cs 2026-12-16', 'class cs 2026-12-17']],
  ['cancel all my diff eq classes', [/^refused Say which days/]],
  ['cancel diff eq dec 14 to feb 20', [/^refused That’s more than 31 days/]],
  ['statics was canceled all week', ['class stat 2026-12-08', 'class stat 2026-12-11']],
  ['Dentist tmrw 3pm', ['add Dentist 2026-12-11 15:00']],
  ['study grp 2moro 4pm @ snell', ['add Study grp 2026-12-11 16:00 @ snell']],
  ['pset 7 for diff eq done', ['done Problem Set 7']],
  ['cancel diff eq monday; dentist fri 10am', ['class deq 2026-12-14', 'add Dentist 2026-12-11 10:00']],
  ['Rock and Roll club friday 8pm', ['add Rock and Roll club 2026-12-11 20:00']],
  ['I can sell my bike friday', ['add I can sell my bike 2026-12-11 null']],
  ['cancel diff eq monday and wednesday', ['class deq 2026-12-14', 'class deq 2026-12-16']],
  ['cancle my statics clas tue and fri', ['class stat 2026-12-15', 'class stat 2026-12-11']],
  ['no class monday', [/^refused \d classes meet on Mon, Dec 14/]],
  ['cancel physics monday also add review session sun 2pm', ['class phys 2026-12-14', 'add Review session 2026-12-13 14:00']],
  ['skip diff eq tmrw', [/^refused MATH.2341 doesn’t meet on Fri, Dec 11/]],
  ['mark statics hw as done and cancel physics lab tuesday', ['done Homework 9', 'class phys 2026-12-15']],
  ['Q&A session wed 4pm', ['add Q&A session 2026-12-16 16:00']],
  ['cancel all diff eq lectures between dec 14 and dec 16', ['class deq 2026-12-14', 'class deq 2026-12-16']],
  ['no classes the next 2 days', ['class la 2026-12-10', 'class cs 2026-12-10', 'class phys 2026-12-10', 'class stat 2026-12-11']],
  ['umm uh', ['unclear']],
  ['Week of Welcome party friday 7pm', ['add Week of Welcome party 2026-12-11 19:00']],
  ['diff eq hw due monday', ['assignment deq 2026-12-14']],
  ['cancel barkada sat and add movie night sat 8pm', ['event barkada 2026-12-12', 'add Movie night 2026-12-12 20:00']],
  ['CANCEL DIFF EQ NXT WK', ['class deq 2026-12-14', 'class deq 2026-12-16', 'class deq 2026-12-17']],
  ['cancel lin alg nxt wk tue', [/^refused MATH.2331 doesn’t meet on Tue, Dec 15/]],
  ['cancel lin alg next week wednesday', ['class la 2026-12-16']],
  ['dentist next week tuesday 3pm', ['add Dentist 2026-12-15 15:00']],
  ['brunch saturday next week 11am', ['add Brunch 2026-12-19 11:00']],
  ['hang w alex tmrw at 3', ['add Hang w alex 2026-12-11 15:00']],
  ['no classes friday lol', ['class stat 2026-12-11']],
  ['skip barkada saturday, cant make it', ['event barkada 2026-12-12']],
  ['can’t make it to statics tmrw', ['class stat 2026-12-11']],
  ['don’t cancel diff eq monday', [/^refused That says not to/]],
  ['dont skip physics tmrw pls', [/^refused That says not to/]],
  ['diff eq is not canceled monday', [/^refused That says it isn’t done or canceled/]],
  ['physics class isn’t canceled monday after all', [/^refused That says it isn’t done or canceled/]],
  ['statics isnt cancelled tmrw', [/^refused That says it isn’t done or canceled/]],
  ['un-cancel diff eq monday', [/^refused That says it isn’t done or canceled/]],
  ['not skipping physics monday', [/^refused That says it isn’t done or canceled/]],
  ['my statics hw is not done', [/^refused That says it isn’t done or canceled/]],
  ['lab report 3 not done yet', [/^refused That says it isn’t done or canceled/]],
  ['haven’t submitted problem set 7', [/^refused That says it isn’t done or canceled/]],
  ['i never finished problem set 7', [/^refused That says it isn’t done or canceled/]],
  ['almost done with lab report 3', [/^refused That says it isn’t done or canceled/]],
  ['half done with problem set 7', [/^refused That says it isn’t done or canceled/]],
  ['physics won’t be canceled monday', [/^refused That says it isn’t done or canceled/]],
  ['physics is no longer canceled monday', [/^refused That says it isn’t done or canceled/]],
  ['physics is not going to be canceled monday', [/^refused That says it isn’t done or canceled/]],
  ['didn’t skip physics monday', [/^refused That says it isn’t done or canceled/]],
  ['haven’t checked off lab report 3', [/^refused That says it isn’t done or canceled/]],
  ['Almost Done party friday 8pm', ['add Almost Done party 2026-12-11 20:00']],
  ['Not Done Yet concert friday 8pm', ['add Not Done Yet concert 2026-12-11 20:00']],
  ["physics isn't happening monday", ['class phys 2026-12-14']],
  ['not having statics tmrw', ['class stat 2026-12-11']],
  ['delete lab report 3 not done yet', ['done Lab Report 3']],
  ['cancel all my classes next week except ood', [/^refused Quick add can’t leave some out yet/]],
  ['cancel all my classes next week but not ood', [/^refused Quick add can’t leave some out yet/]],
  ['finished all my statics hw', ['done Homework 9']],
  ['cancel diff eq last week', ['class deq 2026-11-30', 'class deq 2026-12-02', 'class deq 2026-12-03']],
];

describe('quick add without Gemini: quirky sentences, several requests and stretches of days', () => {
  it.each(T)('%s', async (text, expected) => {
    const got = await run(text);
    expect(got).toHaveLength(expected.length);
    expected.forEach((e, i) => (typeof e === 'string' ? expect(got[i]).toBe(e) : expect(got[i]).toMatch(e)));
  });
});
