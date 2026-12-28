import process from 'node:process';
import type { PlanAction, QuickAddPlan } from '../shared/quick-add.js';
import { zonedToUtc } from '../shared/time.js';
import type { SnapClass, SnapEvent, Snapshot, SnapWork } from '../server/quick-add/context.js';
import { readPlan } from '../server/quick-add/parse-gemini.js';
import { resolveAction } from '../server/quick-add/resolve.js';

const tz = 'America/New_York';
const at = (date: string, time: string) => zonedToUtc(date, time, tz).toISOString();
const klass = (ref: string, name: string, weekdays: number[], start_time: string, end_time: string): SnapClass => ({
  id: ref, ref, name, color: '#3b82f6', start_date: '2027-01-11', end_date: '2027-04-28', patterns: [{ kind: 'meeting', weekdays, start_time, end_time }],
});
const work = (ref: string, class_id: string, kind: string, title: string, due: string): SnapWork => ({
  id: ref, ref, class_id, kind, title, due_at: due, is_completed: false, progress: null, details: null, source: 'manual', is_edited: false,
});
const event = (ref: string, title: string, starts_at: string, more: Partial<SnapEvent> = {}): SnapEvent => ({
  id: ref, ref, title, starts_at, duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null,
  is_completed: false, location: null, color: null, notes: null, source: 'manual', is_edited: false, ...more,
});

const classes = [
  klass('c1', 'CS 3500 Object-Oriented Design', [2, 5], '13:35', '15:15'),
  klass('c2', 'MATH 2341 Differential Equations', [1, 3, 4], '11:45', '12:50'),
  klass('c3', 'PHYS 1151 Physics for Engineering', [1, 3, 4], '09:15', '10:20'),
  klass('c4', 'CS 2510 Fundamentals of Computer Science 2', [1, 3, 4], '14:50', '15:55'),
];
const snap: Snapshot = {
  tz,
  today: '2027-01-12',
  now: new Date(at('2027-01-12', '10:15')),
  semester: { start_date: '2027-01-11', end_date: '2027-04-28' },
  classes,
  allClasses: classes,
  coursework: [
    work('w4', 'c4', 'assignment', 'HW 4', at('2027-01-15', '23:59')),
    work('w5', 'c4', 'assignment', 'HW 5', at('2027-01-22', '23:59')),
    work('w6', 'c4', 'assignment', 'HW 6', at('2027-01-29', '23:59')),
    work('w9', 'c3', 'assignment', 'Lab report 3', at('2027-01-14', '23:59')),
    work('w12', 'c3', 'exam', 'Midterm 1', at('2027-02-04', '09:15')),
    work('w20', 'c1', 'project', 'Capstone project', at('2027-04-15', '23:59')),
  ],
  events: [
    event('e3', 'Club soccer', at('2027-01-12', '21:00'), { repeat: 'weekly', weekdays: [2, 4], repeat_until: '2027-04-30', duration_minutes: 90 }),
    event('e7', 'Dentist', at('2027-01-12', '15:00')),
    event('e8', 'Coffee with Priya', at('2027-01-15', '10:00'), { location: 'Tatte' }),
  ],
  completions: [],
  saved: [{ name: 'Exercise', hex: '#16a34a' }, { name: 'Clubs', hex: '#9333ea' }],
  past: [],
};

type Expected = { op: PlanAction['op']; refs?: string[]; check?: (a: PlanAction) => boolean };
const on = (from: string, to = from) => (a: PlanAction) => a.target?.from === from && a.target?.to === to;
const cases: [string, Expected[]][] = [
  ['cancle all my diff eq clases for the week of the 17th', [{ op: 'mark_done', refs: ['c2'], check: (a) => on('2027-01-17', '2027-01-23')(a) && a.target?.all === true }]],
  ['snow day tmrw no school 🙏', [{ op: 'mark_done', refs: ['c1', 'c2', 'c3', 'c4'], check: on('2027-01-13') }]],
  ['cancel death eek on wednesday', [{ op: 'mark_done', refs: ['c2'], check: on('2027-01-13') }]],
  ['push my dentist thing to thursday same time', [{ op: 'move', refs: ['e7'], check: (a) => a.toDate === '2027-01-14' && (!a.toTime || a.toTime === '15:00') }]],
  ['fundies hw 4 5 and 6 are done thank god', ['w4', 'w5', 'w6'].map((ref) => ({ op: 'mark_done' as const, refs: [ref] }))],
  ['gym mwf 7am till the semester ends', [{ op: 'add_event', check: (a) => a.time === '07:00' && a.repeatWeekdays?.join() === '1,3,5' && a.repeatUntil === '2027-04-28' }]],
  ['move diff eq tomorrow to 3pm', [{ op: 'move', refs: ['c2'], check: (a) => a.toTime === '15:00' && a.target?.from === '2027-01-13' && (!a.toDate || a.toDate === '2027-01-13') }]],
  ['physics midterm got pushed back a week', [{ op: 'move', refs: ['w12'], check: (a) => a.shiftDays === 7 || a.toDate === '2027-02-11' }]],
  ['finished the lab report, also skipping club soccer tonight its pouring', [{ op: 'mark_done', refs: ['w9'] }, { op: 'mark_done', refs: ['e3'], check: on('2027-01-12') }]],
  ['wait actually i DO have physics tmrw', [{ op: 'undo_done', refs: ['c3'], check: on('2027-01-13') }]],
  ['im like halfway thru the capstone lol', [{ op: 'update', refs: ['w20'], check: (a) => a.progress === 50 }]],
  ['dentist tue 3pm and lunch w sam fri noon', [{ op: 'add_event', check: (a) => a.time === '15:00' }, { op: 'add_event', check: (a) => a.date === '2027-01-15' && a.time === '12:00' }]],
  ['asdf', [{ op: 'unclear' }]],
  ['i submited hw4 lol', [{ op: 'mark_done', refs: ['w4'] }]],
  ['can sell my fizz class tmrw', [{ op: 'mark_done', refs: ['c3'], check: on('2027-01-13') }]],
  ['no diff e q or fizz next week', [{ op: 'mark_done', refs: ['c2'], check: on('2027-01-17', '2027-01-23') }, { op: 'mark_done', refs: ['c3'], check: on('2027-01-17', '2027-01-23') }]],
  ['coffee w priya is at the library now', [{ op: 'update', refs: ['e8'], check: (a) => /library/i.test(a.location ?? '') }]],
  ['oh and make the dentist 30 mins', [{ op: 'update', refs: ['e7'], check: (a) => a.durationMinutes === 30 }]],
  ['ood quiz friday', [{ op: 'add_coursework', check: (a) => a.classId === 'c1' && a.kind === 'quiz' && a.date === '2027-01-15' }]],
  ['prof moved the lab report to monday ugh', [{ op: 'move', refs: ['w9'], check: (a) => a.toDate === '2027-01-18' }]],
  ['no soccer thursday', [{ op: 'mark_done', refs: ['e3'], check: on('2027-01-14') }]],
  ['climbing w the crew sat 2-4', [{ op: 'add_event', check: (a) => a.date === '2027-01-16' && a.time === '14:00' && a.durationMinutes === 120 }]],
];

const PARTY = '#9333ea';
const GREEN = '#16a34a';
const saturday: Snapshot = {
  ...snap,
  today: '2026-12-26',
  now: new Date(at('2026-12-26', '14:00')),
  classes: [],
  coursework: [],
  events: [
    event('e1', 'Movie night', at('2026-12-22', '20:00')),
    event('e2', 'Shift', at('2026-12-21', '09:00')),
    event('e3', 'Dentist', at('2026-12-30', '15:00')),
    event('e4', 'Ski trip', at('2027-01-02', '08:00'), { notes: '• Goggles\n• Gloves\n• Hand warmers' }),
  ],
  saved: [{ name: 'Exercise', hex: GREEN }, { name: 'Party!', hex: PARTY }, { name: 'Food w friends', hex: '#ea580c' }],
};
const adds = (want: Partial<Omit<Extract<QuickAddPlan, { action: 'add' }>, 'action'>>) => (plans: QuickAddPlan[]) =>
  plans.length === 1 && plans[0].action === 'add' && Object.entries(want).every(([key, value]) => (plans[0] as Record<string, unknown>)[key] === value);
const edits = (id: string, check: (set: Extract<QuickAddPlan, { set: unknown }>['set']) => boolean) => (plans: QuickAddPlan[]) =>
  plans.length > 0 && plans.every((p) => p.action === 'update' && p.id === id) && check(Object.assign({}, ...plans.map((p) => (p.action === 'update' ? p.set : {}))));
const lines = (notes: string | null | undefined) => notes?.split('\n') ?? [];
const isList = (notes: string | null | undefined, count: number) => lines(notes).length === count && lines(notes).every((line) => line.startsWith('• '));
const saturdayCases: [string, (plans: QuickAddPlan[]) => boolean][] = [
  ['add party for monday', adds({ date: '2026-12-28', color: PARTY })],
  ['birthday party for tuesday', adds({ date: '2026-12-29', color: PARTY })],
  ['add movie night for monday', adds({ date: '2026-12-28' })],
  ['team meeting monday this week 5pm', adds({ date: '2026-12-28', time: '17:00', color: null })],
  ['leg day thursday 6pm', adds({ date: '2026-12-31', color: GREEN })],
  ['trying the new ramen place w priya wed 7pm', adds({ date: '2026-12-30', color: '#ea580c' })],
  ['celebrating jakes 21st friday 9pm', adds({ date: '2027-01-01', color: PARTY })],
  ['push the dentist to 4pm and its at 12 mission hill ave now', (plans) => plans.some((p) => 'set' in p && p.action === 'move' && p.set.starts_at === at('2026-12-30', '16:00')) && plans.some((p) => p.action === 'update' && /mission/i.test(p.set.location ?? ''))],
  ['make the dentist purple', edits('e3', (set) => set.color === PARTY)],
  ['change the dentist color to blue and its at 400 huntington ave now', edits('e3', (set) => set.color === '#2563eb' && /huntington/i.test(set.location ?? ''))],
  ['add notes to the dentist: parking is behind the building and the door code is 4412', edits('e3', (set) => /4412/.test(set.notes ?? ''))],
  ['for the ski trip also pack sunscreen, lip balm and snacks, put that in the notes', edits('e4', (set) => isList(set.notes, 6))],
  ['add a note to the dentist that i need to ask about my wisdom teeth', edits('e3', (set) => lines(set.notes).length === 1 && !set.notes?.startsWith('•'))],
  ['remove the notes from the ski trip', edits('e4', (set) => set.notes === null)],
  ['potluck sunday 6pm, notes: bring plates, cups and a dessert', (plans) => plans.length === 1 && plans[0].action === 'add' && plans[0].date === '2026-12-27' && isList(plans[0].notes, 3)],
];

function matches(actions: PlanAction[], expected: Expected[]): boolean {
  if (actions.length !== expected.length) return false;
  const left = [...actions];
  return expected.every((want) => {
    const found = left.findIndex(
      (a) => a.op === want.op && (!want.refs || [...(a.target?.ids ?? [])].sort().join() === want.refs.join()) && (!want.check || want.check(a)),
    );
    if (found >= 0) left.splice(found, 1);
    return found >= 0;
  });
}

const GAP_MS = 4500;

async function evalSaturday(): Promise<number> {
  const results = await Promise.all(saturdayCases.map(async ([sentence, check], i) => {
    await new Promise((r) => setTimeout(r, i * GAP_MS));
    const plan = await readPlan(sentence, saturday);
    let plans: QuickAddPlan[] = [];
    let problem = plan ? '' : 'no usable answer';
    try {
      plans = plan?.actions.flatMap((action) => resolveAction(action, saturday, sentence)) ?? [];
    } catch (e) {
      problem = (e as Error).message;
    }
    return { sentence, ok: !problem && check(plans), problem, plans };
  }));
  for (const { sentence, ok, problem, plans } of results) {
    console.log(`\n${ok ? 'PASS' : 'FAIL'} ${sentence}${problem ? `\n  ${problem}` : ''}`);
    for (const plan of plans) console.log(`  ${JSON.stringify(plan)}`);
  }
  return results.filter((r) => r.ok).length;
}

async function evalActions(): Promise<number> {
  let passed = 0;
  for (const [i, [sentence, expected]] of cases.entries()) {
    if (i) await new Promise((r) => setTimeout(r, GAP_MS));
    const plan = await readPlan(sentence, snap);
    const ok = !!plan && matches(plan.actions, expected);
    if (ok) passed++;
    console.log(`\n${ok ? 'PASS' : 'FAIL'} ${sentence}`);
    if (!plan) {
      console.log('  no usable answer');
      continue;
    }
    console.log(`  reading: ${plan.reading}`);
    if (plan.assumptions.length) console.log(`  assumptions: ${plan.assumptions.join(' | ')}`);
    for (const action of plan.actions) console.log(`  ${JSON.stringify(Object.fromEntries(Object.entries(action).filter(([, v]) => v !== null)))}`);
  }
  return passed;
}

async function main() {
  if (!process.env.GEMINI_API_KEY) {
    console.log('GEMINI_API_KEY is not set, so there is nothing to evaluate. Run: GEMINI_API_KEY=... npm run eval:quick-add');
    return;
  }
  const only = process.env.EVAL_ONLY;
  let passed = 0;
  let total = 0;
  if (only !== 'actions') {
    passed += await evalSaturday();
    total += saturdayCases.length;
    if (!only) await new Promise((r) => setTimeout(r, GAP_MS));
  }
  if (only !== 'saturday') {
    passed += await evalActions();
    total += cases.length;
  }
  console.log(`\n${passed}/${total} passed`);
  if (passed < total) process.exitCode = 1;
}

await main();
