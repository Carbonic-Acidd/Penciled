import { useRef, type CSSProperties, type KeyboardEvent } from 'react';
import { addDays, dateRange } from '../../../shared/time';
import { formatDate, WEEKDAY_NAMES } from '../../lib/format';
import { itemDates, type CalendarItem } from './build-items';
import { ItemChip, shortTitle } from './item-chip';
import { useMonthDrag } from './month-drag';
import type { Place } from './move-day';
import { markShape, packMarks, type MarkShape } from './month-marks';
import { useCarry } from './use-carry';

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
  onMove?: (i: CalendarItem, to: Place) => void;
  onStuck?: (why: string) => void;
  onSay?: (words: string) => void;
  onDay: (date: string) => void;
}) {
  const { from, to, month, today, selected, compact, byDate, tz, onOpen, onMove, onStuck, onSay, onDay } = props;
  const root = useRef<HTMLDivElement>(null);
  const { busy, held, width, landsOn, grab, grid } = useMonthDrag({ byDate, tz, onMove });
  const dates = dateRange(from, to);
  const { onKeyDown, ghost, carried } = useCarry({ root, view: 'month', days: dates, byDate, tz, busy, onMove, onStuck, onSay });
  const landing = new Set(carried && !carried.back ? itemDates(carried.item, from, to, tz) : []);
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
    <div className={`month${compact ? ' compact' : ''}${held ? ' dragging' : ''}`} ref={root} onKeyDown={compact ? undefined : onKeyDown} {...grid}>
      {WEEKDAY_NAMES.map((d) => (
        <div key={d} className="month-head" aria-hidden>{compact ? d[0] : d}</div>
      ))}
      {dates.map((date) => {
        const items = [...(byDate.get(date) ?? [])].sort(dueFirst);
        const passed = date < today && date.slice(0, 7) === month && month === today.slice(0, 7);
        const cls = `month-cell${date.slice(0, 7) !== month ? ' other-month' : ''}${passed ? ' passed' : ''}${passed && date === addDays(today, -1) ? ' latest' : ''}${date === today ? ' today' : ''}${date === selected ? ' selected' : ''}`;
        if (compact) {
          const { rows, bars, more } = packMarks(items);
          const label = `${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${date === today ? ', today' : ''}${countLabel(items)}`;
          return (
            <button key={date} type="button" className={cls} aria-label={label} aria-pressed={date === selected} aria-current={date === today ? 'date' : undefined} data-date={date} tabIndex={date === stop ? 0 : -1} onKeyDown={(e) => move(e, date)} onClick={() => onDay(date)}>
              <span className="day-num">{Number(date.slice(8))}</span>
              <span className="marks" aria-hidden>
                {/* Rows are positions, so a mark that moves to another row slides there instead of fading. */}
                {rows.map((row, n) => (
                  <span key={n} className="mark-row">
                    {row.map((i) => <span key={i.key} className={`${markShape(i)}${i.isCompleted ? ' done' : ''}`} style={color(i)} data-item-id={i.itemId} />)}
                  </span>
                ))}
                {bars.map((i) => <span key={i.key} className={`bar${i.isCompleted ? ' done' : ''}`} style={color(i)} data-item-id={i.itemId} />)}
                {more > 0 && <span className="more-marks">+{more}</span>}
              </span>
            </button>
          );
        }
        return (
          <div key={date} className={`${cls}${landsOn(date) || landing.has(date) ? ' landing' : ''}`} data-date={date}>
            {/* Out of the Tab order (about 35 stops): D opens day view and the chips stay focusable. */}
            <button type="button" className="day-num" tabIndex={-1} aria-label={`${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${date === today ? ', today' : ''}`} aria-current={date === today ? 'date' : undefined} onClick={() => onDay(date)}>
              {Number(date.slice(8))}
            </button>
            {items.slice(0, MAX_PER_DAY).map((i) => (
              <ItemChip key={i.key} item={i} date={date} tz={tz} onOpen={onOpen} onGrab={grab(i, date)} lifted={i.key === (held ?? carried)?.key} />
            ))}
            {items.length > MAX_PER_DAY && (
              <button type="button" className="more" aria-label={`${items.length - MAX_PER_DAY} more on ${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}`} onClick={() => onDay(date)}>+{items.length - MAX_PER_DAY} more</button>
            )}
            {carried?.date === date && (
              <div ref={ghost} className={`chip carried by-key${carried.item.isCompleted ? ' done' : ''}`} style={color(carried.item)} aria-hidden="true">
                <span className="chip-text"><span className="ink">{shortTitle(carried.item)}</span></span>
              </div>
            )}
          </div>
        );
      })}
      {held && (
        <div className={`chip carried${held.isCompleted ? ' done' : ''}`} style={{ ...color(held), width }} aria-hidden="true">
          <span className="chip-text"><span className="ink">{shortTitle(held)}</span></span>
        </div>
      )}
    </div>
  );
}
