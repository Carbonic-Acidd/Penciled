import type { KeyboardEvent, ReactNode } from 'react';
import type { ClassSection } from '../../../shared/syllabus';
import { formatWallTime, WEEKDAY_NAMES } from '../../lib/format';

/** Picked section per group: the index into the draft's sections, keyed by group ('' when the syllabus has one kind). */
export type Picks = Record<string, number>;

export const groupKey = (s: ClassSection) => s.group ?? '';

/** The groups to answer, in order of first appearance. */
export function groupsOf(sections: ClassSection[]): string[] {
  return [...new Set(sections.map(groupKey))];
}

/** The picked sections, in group order (groups not answered yet are left out). */
export function pickedSections(sections: ClassSection[], picks: Picks): ClassSection[] {
  return groupsOf(sections).flatMap((g) => (picks[g] === undefined ? [] : [sections[picks[g]]]));
}

/** "Sec 02", or "Lecture Sec 02" when the syllabus has several kinds (not "Lecture Lecture 1"). */
const pickName = (s: ClassSection) => (s.group && !s.label.toLowerCase().startsWith(s.group.toLowerCase()) ? `${s.group} ${s.label}` : s.label);

/** The picks as one short line for the syllabus reading: "Lecture Sec 02, Recitation R05". */
export const sectionLine = (sections: ClassSection[], picks: Picks) => pickedSections(sections, picks).map(pickName).join(', ').slice(0, 200);

/** "Pick your section first." / "Pick your lecture and recitation first." for the groups still unanswered. */
export function pickMessage(sections: ClassSection[], picks: Picks): string {
  const missing = groupsOf(sections).filter((g) => picks[g] === undefined);
  if (!missing.length) return '';
  const names = missing.map((g) => g.toLowerCase() || 'section');
  return `Pick your ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]} first.`;
}

/** "Mon, Wed, Fri 10:30am–11:35am · Snell 108"; several meetings join with " + ", each with its own room when they differ. */
function summary(s: ClassSection): string {
  const time = (m: ClassSection['meetings'][number]) => `${m.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', ')} ${formatWallTime(m.startTime)}–${formatWallTime(m.endTime)}`;
  const rooms = [...new Set(s.meetings.map((m) => m.location).filter(Boolean))];
  if (rooms.length > 1) return s.meetings.map((m) => [time(m), m.location].filter(Boolean).join(' · ')).join(' + ');
  return [s.meetings.map(time).join(' + '), rooms[0]].filter(Boolean).join(' · ');
}

/**
 * "Which section is yours?": one radio group per group of sections. Arrow keys move the pick, as in any radio group;
 * the picked option (or the first) is the one Tab stops on.
 */
export function SectionPicker({ sections, picks, onPick, onNone, error }: {
  sections: ClassSection[]; picks: Picks; onPick: (index: number) => void; onNone: () => void; error?: ReactNode;
}) {
  const groups = groupsOf(sections);

  function onKey(e: KeyboardEvent<HTMLDivElement>, members: number[]) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const at = members.indexOf(Number((e.target as HTMLElement).dataset.index));
    const next = members[(at + step + members.length) % members.length];
    onPick(next);
    e.currentTarget.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus();
  }

  return (
    <div className="section-picker">
      {groups.map((g) => {
        const members = sections.flatMap((s, i) => (groupKey(s) === g ? [i] : []));
        const tabStop = picks[g] ?? members[0];
        const id = `section-question-${g.replace(/\W+/g, '-').toLowerCase() || 'all'}`;
        return (
          <div key={g} className="section-group">
            <h3 id={id} className="section-question">{g ? `Which ${g.toLowerCase()} is yours?` : `This syllabus lists ${members.length} sections. Which is yours?`}</h3>
            <div role="radiogroup" aria-labelledby={id} aria-required="true" aria-describedby={error ? 'class-form-error' : undefined} className="section-options" onKeyDown={(e) => onKey(e, members)}>
              {members.map((i) => (
                <button key={i} type="button" role="radio" aria-checked={picks[g] === i} tabIndex={i === tabStop ? 0 : -1} data-index={i} className="section-option" onClick={() => onPick(i)}>
                  <strong>{sections[i].label}</strong>
                  <span className="section-option-times">{summary(sections[i])}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {error}
      <div className="add-chips">
        <button type="button" className="text-button" onClick={onNone}>None of these</button>
      </div>
    </div>
  );
}
