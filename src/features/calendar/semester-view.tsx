import type { CSSProperties, ReactNode } from 'react';
import { Squiggle } from '../../components/squiggle';
import { useHiddenItems } from '../../lib/data-events';
import { formatDate } from '../../lib/format';
import { useMediaQuery, WIDE } from '../../lib/use-media-query';
import { useDoneMarks } from './done-marks';
import { markShape } from './month-marks';
import { shade } from './pencil-bar';
import { heavyWeeks, semesterWeeks, weekDates, weekLoad, type Week } from './semester-weeks';
import type { SemesterState } from './use-semester';

const FULL_LOAD = 8;
const BAR = { phone: 112, wide: 220 };
const SHORTEST_BAR = 14;

function weekLabel(week: Week, heavy: boolean, now: boolean) {
  const open = week.items.filter((i) => !i.done);
  const exams = open.filter((i) => i.type === 'exam');
  return [
    `Week of ${formatDate(week.from, { month: 'long', day: 'numeric' })}`,
    open.length ? `${open.length} due` : 'nothing due',
    exams.length && `${exams.length} ${exams.length === 1 ? 'exam' : 'exams'}: ${exams.map((i) => i.title).join(', ')}`,
    heavy && 'heavy week',
    now && 'this week',
  ].filter(Boolean).join(', ');
}

function PencilBar({ width, seed, heavy }: { width: number; seed: number; heavy: boolean }) {
  return (
    <svg className="sem-bar" aria-hidden width={width} height={14} viewBox={`0 0 ${width} 14`}>
      <path d={shade(width, seed)} />
      {heavy && <path d={shade(width, seed + 1, 1.3)} />}
    </svg>
  );
}

export function SemesterView(props: { term: SemesterState; tz: string; today: string; hidden: string[]; empty: ReactNode; onWeek: (date: string) => void }) {
  const { term, tz, today, hidden, empty, onWeek } = props;
  const wide = useMediaQuery(WIDE);
  const gone = useHiddenItems();
  const marks = useDoneMarks();

  if (!term.ready) return <div className="sem">{term.error ? <p className="error">{term.error}</p> : <Squiggle />}</div>;
  if (!term.semester) return <div className="sem">{empty}</div>;

  const rows = (term.work ?? [])
    .filter((r) => !gone.has(r.id) && !hidden.includes(r.type))
    .map((r) => ({ ...r, done: marks.get(`coursework:${r.id}`)?.done ?? r.done }));
  const weeks = semesterWeeks(term.semester, rows, tz);
  const heavy = heavyWeeks(weeks);
  const full = Math.max(FULL_LOAD, ...weeks.map((w) => weekLoad(w.items)));
  const named = wide ? ['exam', 'project'] : ['exam'];

  return (
    <div className="sem">
      <ol className="sem-sheet">
        {weeks.map((week, n) => {
          const now = week.from <= today && today <= week.to;
          const load = weekLoad(week.items);
          const isHeavy = heavy.has(week.start);
          const names = week.items.filter((i) => named.includes(i.type));
          return (
            <li key={week.start}>
              <button
                type="button"
                className={`sem-week${now ? ' now' : ''}${week.to < today ? ' past' : ''}${isHeavy ? ' heavy' : ''}`}
                aria-label={weekLabel(week, isHeavy, now)}
                aria-current={now ? 'date' : undefined}
                onClick={() => onWeek(week.from)}
              >
                <span className="sem-dates">{weekDates(week.from, week.to)}</span>
                <span className="sem-due">
                  {load > 0 && <PencilBar width={Math.max(SHORTEST_BAR, Math.round((load / full) * (wide ? BAR.wide : BAR.phone)))} seed={n + 1} heavy={isHeavy} />}
                  {week.items.map((i) => (
                    <span key={i.id} className={`${markShape(i)}${i.done ? ' done' : ''}`} style={{ '--c': i.color } as CSSProperties} data-item-id={i.id} />
                  ))}
                </span>
                {(isHeavy || names.length > 0) && (
                  <span className="sem-names">
                    {isHeavy && <span className="sem-heavy">Heavy week</span>}
                    {names.map((i) => <span key={i.id} className={`sem-name${i.done ? ' done' : ''}`}>{i.title}</span>)}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
