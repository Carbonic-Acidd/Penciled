import type { CSSProperties, KeyboardEvent } from 'react';
import { dateRange } from '../../../shared/time';
import { formatDate, WEEKDAY_NAMES } from '../../lib/format';
import type { CalendarItem } from './build-items';
import { ItemChip } from './item-chip';
import { markShape, packMarks, type MarkShape } from './month-marks';
import { nowAt, nowOnBars, useNow } from './now';

const MAX_PER_DAY = 4;
const STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

// Deadlines first, so weekly classes never push them into "+N more"; then by time.
const dueFirst = (a: CalendarItem, b: CalendarItem) => Number(b.isMarker) - Number(a.isMarker) || a.startsAt.getTime() - b.startsAt.getTime();
const color = (i: CalendarItem) => ({ '--c': i.color }) as CSSProperties;
const NOUNS: [MarkShape, string, string][] = [['bar', 'class or event', 'classes or events'], ['diamond', 'exam or quiz', 'exams or quizzes'], ['dot', 'assignment or project', 'assignments or projects']];
/** The phone cell's marks, in words: ", 1 class or event, 2 exams or quizzes". */
const countLabel = (items: CalendarItem[]) => NOUNS.map(([shape, one, many]) => {
  const n = items.filter((i) => markShape(i) === shape).length;
  return n ? `, ${n} ${n === 1 ? one : many}` : '';
}).join('');

const ARROW = 'M2.5 7.6C5.5 6.4 9 7.8 14.5 7M10.2 2.8C11.6 4.8 13.2 6 15.4 7C13 8.2 11.4 9.6 10.6 11.4';
function NowArrow({ edge }: { edge: string }) {
  return (
    <svg className={`now-arrow ${edge}`} viewBox="0 0 18 14">
      <path d={ARROW} />
      <path d={ARROW} />
    </svg>
  );
}

/**
 * Laptop: a grid of titled chips; the day number opens that day.
 * Phone (compact): no text, just marks (see month-marks.ts): bars for classes and events, diamonds for exams and quizzes,
 * dots for assignments and projects; tapping a day selects it.
 */
export function MonthView(props: {
  from: string;
  to: string;
  month: string;
  today: string;
  selected?: string;
  compact?: boolean;
  byDate: Map<string, CalendarItem[]>;
  tz: string;
  onOpen: (i: CalendarItem) => void;
  onDay: (date: string) => void;
}) {
  const { from, to, month, today, selected, compact, byDate, tz, onOpen, onDay } = props;
  const dates = dateRange(from, to);
  const now = useNow();
  // Phone: one Tab stop for the whole grid (the selected day, else today, else the 1st); arrow keys move the day.
  const stop = [selected, today, `${month}-01`].find((d) => d && dates.includes(d));
  const move = (e: KeyboardEvent<HTMLButtonElement>, date: string) => {
    const next = dates[dates.indexOf(date) + (STEP[e.key] ?? NaN)];
    if (!next) return;
    e.preventDefault();
    const grid = e.currentTarget.parentElement;
    onDay(next);
    requestAnimationFrame(() => grid?.querySelector<HTMLElement>(`[data-date="${next}"]`)?.focus());
  };
  return (
    <div className={`month${compact ? ' compact' : ''}`}>
      {WEEKDAY_NAMES.map((d) => (
        <div key={d} className="month-head" aria-hidden>{compact ? d[0] : d}</div>
      ))}
      {dates.map((date) => {
        const items = [...(byDate.get(date) ?? [])].sort(dueFirst);
        const cls = `month-cell${date.slice(0, 7) !== month ? ' other-month' : ''}${date === today ? ' today' : ''}${date === selected ? ' selected' : ''}`;
        if (compact) {
          const { rows, bars, more } = packMarks(items);
          const running = (date === today && nowAt(byDate.get(date) ?? [], now, tz)?.running) || [];
          const examRow = rows.findIndex((row) => row.some((i) => running.includes(i.key)));
          const at = date === today && examRow === -1 ? nowOnBars(bars, now, tz) : null;
          const label = `${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${date === today ? ', today' : ''}${countLabel(items)}`;
          return (
            <button key={date} type="button" className={cls} aria-label={label} aria-pressed={date === selected} aria-current={date === today ? 'date' : undefined} data-date={date} tabIndex={date === stop ? 0 : -1} onKeyDown={(e) => move(e, date)} onClick={() => onDay(date)}>
              <span className="day-num">{Number(date.slice(8))}</span>
              <span className="marks" aria-hidden>
                {/* Rows are positions, so a mark that moves to another row slides there instead of fading. */}
                {rows.map((row, n) => (
                  <span key={n} className="mark-row">
                    {n === examRow && <NowArrow edge="on" />}
                    {row.map((i) => <span key={i.key} className={`${markShape(i)}${i.isCompleted ? ' done' : ''}`} style={color(i)} data-item-id={i.itemId} />)}
                  </span>
                ))}
                {bars.map((i) => <span key={i.key} className={`bar${i.isCompleted ? ' done' : ''}`} style={color(i)} data-item-id={i.itemId}>{at?.key === i.key && <NowArrow edge={at.edge} />}</span>)}
                {more > 0 && <span className="more-marks">+{more}</span>}
              </span>
            </button>
          );
        }
        return (
          <div key={date} className={cls}>
            {/* Out of the Tab order (about 35 stops): D opens day view and the chips stay focusable. */}
            <button type="button" className="day-num" tabIndex={-1} aria-label={`${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${date === today ? ', today' : ''}`} aria-current={date === today ? 'date' : undefined} onClick={() => onDay(date)}>
              {Number(date.slice(8))}
            </button>
            {items.slice(0, MAX_PER_DAY).map((i) => (
              <ItemChip key={i.key} item={i} date={date} tz={tz} onOpen={onOpen} />
            ))}
            {items.length > MAX_PER_DAY && (
              <button type="button" className="more" aria-label={`${items.length - MAX_PER_DAY} more on ${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}`} onClick={() => onDay(date)}>+{items.length - MAX_PER_DAY} more</button>
            )}
          </div>
        );
      })}
    </div>
  );
}
