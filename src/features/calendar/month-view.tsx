import { useState, type CSSProperties, type KeyboardEvent } from 'react';
import { addDays, dateRange } from '../../../shared/time';
import { formatDate, WEEKDAY_NAMES } from '../../lib/format';
import { isAllDay, itemDates, type CalendarItem } from './build-items';
import { ItemChip, shortTitle } from './item-chip';
import { useMonthDrag } from './month-drag';
import { MARK_LINES, markShape, packMarks, type MarkShape } from './month-marks';
import { fillDay, weekSegments } from './month-spans';

const MAX_PER_DAY = 4;
const COMPACT_SPAN_LINES = 2;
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
  onMove?: (i: CalendarItem, date: string) => void;
  onDay: (date: string) => void;
}) {
  const { from, to, month, today, selected, compact, byDate, tz, onOpen, onMove, onDay } = props;
  const { held, width, landsOn, grab, grid } = useMonthDrag({ byDate, tz, onMove });
  const dates = dateRange(from, to);
  const [hovered, setHovered] = useState<string>();
  const spans = [...new Map([...byDate.values()].flat().filter((i) => isAllDay(i.startsAt, i.endsAt, tz)).map((i) => [i.key, { item: i, first: i.date, last: itemDates(i, i.date, '9999-12-31', tz).at(-1) ?? i.date }])).values()].filter((s) => s.last > s.first);
  const spanning = new Set(spans.map((s) => s.item.key));
  const segments = new Map(Array.from({ length: dates.length / 7 }, (_, w) => [...weekSegments(dates.slice(w * 7, w * 7 + 7), spans)]).flat());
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
    <div className={`month${compact ? ' compact' : ''}${held ? ' dragging' : ''}`} {...grid} onPointerOver={(e) => setHovered(e.target instanceof Element ? e.target.closest<HTMLElement>('.chip.span')?.dataset.itemKey : undefined)} onPointerLeave={() => setHovered(undefined)}>
      {WEEKDAY_NAMES.map((d) => (
        <div key={d} className="month-head" aria-hidden>{compact ? d[0] : d}</div>
      ))}
      {dates.map((date) => {
        const rest = (byDate.get(date) ?? []).filter((i) => !spanning.has(i.key)).sort(dueFirst);
        const lanes = segments.get(date) ?? [];
        const passed = date < today && date.slice(0, 7) === month && month === today.slice(0, 7);
        const cls = `month-cell${date.slice(0, 7) !== month ? ' other-month' : ''}${passed ? ' passed' : ''}${passed && date === addDays(today, -1) ? ' latest' : ''}${date === today ? ' today' : ''}${date === selected ? ' selected' : ''}`;
        if (compact) {
          const shown = Array.from(lanes.slice(0, COMPACT_SPAN_LINES));
          while (shown.length && !shown[shown.length - 1]) shown.pop();
          const { rows, bars, more: left } = packMarks(rest, MARK_LINES - shown.length);
          const more = left + lanes.slice(COMPACT_SPAN_LINES).filter(Boolean).length;
          const items = byDate.get(date) ?? [];
          const label = `${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${date === today ? ', today' : ''}${countLabel(items)}`;
          return (
            <button key={date} type="button" className={cls} aria-label={label} aria-pressed={date === selected} aria-current={date === today ? 'date' : undefined} data-date={date} tabIndex={date === stop ? 0 : -1} onKeyDown={(e) => move(e, date)} onClick={() => onDay(date)}>
              <span className="day-num">{Number(date.slice(8))}</span>
              <span className="marks" aria-hidden>
                {shown.map((s, n) => (s?.head
                  ? <span key={s.item.key} className={`bar span-bar${s.before ? ' before' : ''}${s.after ? ' after' : ''}${s.item.isCompleted ? ' done' : ''}`} style={{ ...color(s.item), '--days': s.days } as CSSProperties} data-item-id={s.item.itemId} />
                  : <span key={n} className="span-gap" />))}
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
        const { slots, more } = fillDay(lanes, rest, MAX_PER_DAY);
        return (
          <div key={date} className={`${cls}${landsOn(date) ? ' landing' : ''}`} data-date={date}>
            {/* Out of the Tab order (about 35 stops): D opens day view and the chips stay focusable. */}
            <button type="button" className="day-num" tabIndex={-1} aria-label={`${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${date === today ? ', today' : ''}`} aria-current={date === today ? 'date' : undefined} onClick={() => onDay(date)}>
              {Number(date.slice(8))}
            </button>
            {slots.map((slot, row) => {
              if (slot.kind === 'gap') return <span key={row} className="chip-gap" />;
              const i = slot.kind === 'span' ? slot.segment.item : slot.item;
              return <ItemChip key={i.key} item={i} segment={slot.kind === 'span' ? slot.segment : undefined} hovered={i.key === hovered} date={date} tz={tz} onOpen={onOpen} onGrab={grab(i, date)} lifted={i.key === held?.key} />;
            })}
            {more > 0 && (
              <button type="button" className="more" aria-label={`${more} more on ${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}`} onClick={() => onDay(date)}>+{more} more</button>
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
