import { SHOWN_DETAILS, type QuickAddPlan } from '../../shared/quick-add.js';
import { daysBetween } from '../../shared/time.js';
import { summarize } from './plan-add.js';
import { shortName, spanLabel } from './plan-done.js';

const LINE = 60;
const VERBS = ['done', 'add', 'move', 'update', 'undone'] as const;
type Verb = (typeof VERBS)[number];
type Toggled = Extract<QuickAddPlan, { action: 'done' | 'undone' }>;

const clip = (text: string, room = LINE) => (text.length > room ? `${text.slice(0, room - 1).trimEnd()}…` : text);
const meetings = (plan: QuickAddPlan) => (plan.action === 'done' || plan.action === 'undone' ? plan.times?.length || 1 : 1);
const label = (plan: QuickAddPlan) => (plan.type === 'class' ? shortName(plan.title) : plan.title);
const toggles = (plan: QuickAddPlan): plan is Toggled => plan.action === 'done' || plan.action === 'undone';

const nameOf = (plan: QuickAddPlan) => {
  if (plan.type !== 'coursework') return plan.type === 'class' ? 'class' : 'event';
  return plan.action === 'add' ? plan.kind : 'item';
};

function counted(plans: QuickAddPlan[]): string {
  const count = plans.reduce((sum, p) => sum + meetings(p), 0);
  const names = new Set(plans.map(nameOf));
  const noun = names.size === 1 ? [...names][0] : 'item';
  if (count === 1) return `1 ${noun}`;
  return `${count} ${noun === 'class' ? 'classes' : noun === 'quiz' ? 'quizzes' : `${noun}s`}`;
}

function headline(plans: QuickAddPlan[]): string {
  const groups = VERBS.map((verb) => [verb, plans.filter((p) => p.action === verb)] as const).filter(([, group]) => group.length);
  const terse = groups.length > 2;
  const phrase = (verb: Verb, group: QuickAddPlan[]) => {
    const what = terse ? String(group.reduce((sum, p) => sum + meetings(p), 0)) : counted(group);
    switch (verb) {
      case 'done': return `marked ${what} done`;
      case 'add': return `added ${what}`;
      case 'move': return `moved ${what}`;
      case 'update': return `updated ${what}`;
      case 'undone': return terse || groups.length > 1 ? `back on ${what}` : `put ${what} back on`;
    }
  };
  const text = groups.map(([verb, group]) => phrase(verb, group)).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function named(prefix: string, names: string[]): string {
  for (let shown = names.length; shown > 0; shown--) {
    const rest = names.length - shown;
    const line = `${prefix}${names.slice(0, shown).join(', ')}${rest ? ` +${rest} more` : ''}`;
    if (line.length <= LINE) return line;
  }
  const rest = names.length - 1;
  const tail = rest ? ` +${rest} more` : '';
  return `${prefix}${clip(names[0], LINE - prefix.length - tail.length)}${tail}`;
}

function detailLines(plans: QuickAddPlan[], today: string, tz: string): string[] {
  const subjects = new Map<string, QuickAddPlan[]>();
  plans.forEach((plan, i) => {
    let key = `${i}`;
    if (plan.action === 'done' || plan.action === 'undone') key = plan.perOccurrence ? `${plan.action}:${plan.type}:${plan.id}` : plan.action;
    subjects.set(key, [...(subjects.get(key) ?? []), plan]);
  });
  const dayList = (dates: string[]) => {
    if (dates.every((d) => d >= today && daysBetween(today, d) <= 6)) return dates.map((d) => summarize({ title: '', date: d }, today, tz) || 'today').join(', ');
    return dates.map((d, i) => {
      const at = new Date(`${d}T12:00:00Z`);
      const sameMonth = i > 0 && dates[i - 1].slice(0, 7) === d.slice(0, 7);
      return at.toLocaleDateString('en-US', sameMonth ? { timeZone: 'UTC', day: 'numeric' } : { timeZone: 'UTC', month: 'short', day: 'numeric' });
    }).join(', ');
  };
  return [...subjects.values()].map((group) => {
    const [first] = group;
    if (first.action === 'add') return clip(`Added ${first.summary}`);
    if (first.action === 'move' || first.action === 'update') return clip(first.summary);
    const toggled = group.filter(toggles);
    const back = first.action === 'undone' ? 'Back on: ' : '';
    if (!toggled[0].perOccurrence) return named(back || 'Done: ', toggled.map((p) => p.title));
    const dates = [...new Set(toggled.map((p) => p.date))].sort();
    const count = group.reduce((sum, p) => sum + meetings(p), 0);
    const when = dates.length <= SHOWN_DETAILS
      ? dayList(dates)
      : `${count} ${first.type === 'class' ? 'classes' : 'times'} ${spanLabel({ from: dates[0], to: dates[dates.length - 1] })}`;
    const tail = back ? ` ${when}` : `: ${when}`;
    return `${back}${clip(label(first), LINE - back.length - tail.length)}${tail}`;
  });
}

export function summarizeChanges(plans: QuickAddPlan[], today: string, tz: string): { summary: string; details: string[] } {
  if (plans.length === 1) return { summary: plans[0].summary, details: [] };
  if (plans.length === 2) return { summary: plans.map((p) => (p.action === 'add' ? `Added ${p.summary}` : p.summary)).join(' · '), details: [] };
  const lines = detailLines(plans, today, tz);
  const details = lines.length > SHOWN_DETAILS ? [...lines.slice(0, SHOWN_DETAILS - 1), `+${lines.length - SHOWN_DETAILS + 1} more`] : lines;
  return { summary: headline(plans), details };
}
