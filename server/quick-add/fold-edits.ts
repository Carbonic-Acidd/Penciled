import type { PlanAction } from '../../shared/quick-add.js';
import { HttpError } from '../http.js';
import type { SnapClass, SnapEvent, Snapshot } from './context.js';
import { meansEveryWeek } from './move-rule.js';
import { findNamed } from './named-item.js';

function recurringItem({ target }: PlanAction, snap: Snapshot): SnapClass | SnapEvent | undefined {
  if (!target || (target.ids?.length ?? 0) > 1) return undefined;
  const [id] = target.ids ?? [];
  const pick = (events: SnapEvent[], classes: SnapClass[]) => classes[0] ?? events.find((e) => e.repeat === 'weekly');
  if (id) return pick(snap.events.filter((e) => e.id === id), snap.allClasses.filter((c) => c.id === id));
  if (!target.words) return undefined;
  try {
    const { events, classes } = findNamed(target.words, target, snap);
    return pick(events, classes);
  } catch (e) {
    if (e instanceof HttpError) return undefined;
    throw e;
  }
}

export function foldEdits(actions: PlanAction[], snap: Snapshot): PlanAction[] {
  const moves = new Map<PlanAction, { item: SnapClass | SnapEvent; edits: PlanAction }>();
  for (const action of actions) {
    const item = action.op === 'move' ? recurringItem(action, snap) : undefined;
    if (item) moves.set(action, { item, edits: { ...action, color: null } });
  }
  const isFolded = (action: PlanAction) => {
    const item = action.op === 'update' && moves.size ? recurringItem(action, snap) : undefined;
    if (!item || meansEveryWeek(action.said ?? '', 'name' in item ? item.name : item.title)) return false;
    const same = [...moves].filter(([, m]) => m.item.id === item.id);
    const [, move] = same.find(([a]) => action.target?.from && a.target?.from === action.target.from) ?? same[0] ?? [];
    if (!move) return false;
    const { title, location, color, durationMinutes, notes, replaceNotes } = action;
    move.edits = {
      ...move.edits,
      ...(title ? { newTitle: title } : {}), ...(location ? { location } : {}), ...(color ? { color } : {}), ...(durationMinutes ? { durationMinutes } : {}),
      ...(notes?.length ? { notes: [...(move.edits.notes ?? []), ...notes] } : {}), ...(replaceNotes ? { replaceNotes } : {}),
    };
    return true;
  };
  const kept = actions.filter((action) => !isFolded(action));
  return kept.map((action) => moves.get(action)?.edits ?? action);
}
