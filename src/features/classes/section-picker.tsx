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

/**
 * "Mon, Wed, Fri 10:30am–11:35am · Snell 108"; several meetings join with " + ", each with its own room when they differ.
 * A meeting's days and time, and its room, each wrap as one piece (a narrow card never splits "Snell 108" or "10:30am–11:35am").
 */
function Summary({ s }: { s: ClassSection }) {
  const time = (m: ClassSection['meetings'][number]) => [`${m.weekdays.map((d) => WEEKDAY_NAMES[d]).join(', ')} ${formatWallTime(m.startTime)}–${formatWallTime(m.endTime)}`];
  const rooms = [...new Set(s.meetings.map((m) => m.location).filter(Boolean))];
  // Each meeting's pieces, then " ·" / " +" glued to the piece before, so no line starts with one.
  const meetings = rooms.length > 1 ? s.meetings.map((m) => [...time(m), ...(m.location ? [m.location] : [])]) : s.meetings.map(time);
  if (rooms.length === 1) meetings[meetings.length - 1].push(rooms[0]!);
  const units = meetings.flatMap((pieces, i) => pieces.map((p, j) => (j === 0 && pieces.length > 1 ? `${p}\u00a0·` : j === pieces.length - 1 && i < meetings.length - 1 ? `${p}\u00a0+` : p)));
  return <span className="section-option-times">{units.map((u, i) => <span key={i}>{i > 0 && ' '}<span className="section-unit">{u}</span></span>)}</span>;
}

/**
 * "Which section is yours?": one radio group per group of sections. Arrow keys move the pick, Home and End jump to the
 * first and last, as in any radio group; the picked option (or the first) is the one Tab stops on. After a Save with
 * groups unanswered, those groups get a red edge and the message sits under the first of them. "None of these" applies
 * to the whole picker, so it sits apart, after every group.
 */
export function SectionPicker({ sections, picks, onPick, onNone, error }: {
  sections: ClassSection[]; picks: Picks; onPick: (index: number) => void; onNone: () => void; error?: ReactNode;
}) {
  const groups = groupsOf(sections);
  const firstOpen = groups.find((g) => picks[g] === undefined);

  function onKey(e: KeyboardEvent<HTMLDivElement>, members: number[]) {
    const at = members.indexOf(Number((e.target as HTMLElement).dataset.index));
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    const next = e.key === 'Home' ? members[0] : e.key === 'End' ? members[members.length - 1] : step ? members[(at + step + members.length) % members.length] : undefined;
    if (next === undefined) return;
    e.preventDefault();
    onPick(next);
    e.currentTarget.querySelector<HTMLElement>(`[data-index="${next}"]`)?.focus();
  }

  return (
    <div className="section-picker">
      {groups.map((g) => {
        const members = sections.flatMap((s, i) => (groupKey(s) === g ? [i] : []));
        const tabStop = picks[g] ?? members[0];
        const id = `section-question-${g.replace(/\W+/g, '-').toLowerCase() || 'all'}`;
        const invalid = !!error && picks[g] === undefined;
        return (
          <div key={g} className="section-group">
            <h3 id={id} className="section-question">
              {g ? `Which ${g.toLowerCase()} is yours?` : <><span className="section-unit">This syllabus lists {members.length} sections.</span> <span className="section-unit">Which is yours?</span></>}
            </h3>
            <div role="radiogroup" aria-labelledby={id} aria-required="true" aria-invalid={invalid || undefined} aria-describedby={invalid ? 'class-form-error' : undefined} className="section-options" onKeyDown={(e) => onKey(e, members)}>
              {members.map((i) => (
                <button key={i} type="button" role="radio" aria-checked={picks[g] === i} tabIndex={i === tabStop ? 0 : -1} data-index={i} className="section-option" onClick={() => onPick(i)}>
                  <strong>{sections[i].label}</strong>
                  <Summary s={sections[i]} />
                </button>
              ))}
            </div>
            {g === firstOpen && error}
          </div>
        );
      })}
      {firstOpen === undefined && error}
      <div className="section-none">
        <button type="button" className="text-button" onClick={onNone}>None of these — keep every time</button>
      </div>
    </div>
  );
}
