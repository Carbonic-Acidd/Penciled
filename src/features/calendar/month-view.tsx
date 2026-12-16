import type { CSSProperties, KeyboardEvent } from 'react';
import { dateRange } from '../../../shared/time';
import { formatDate, WEEKDAY_NAMES } from '../../lib/format';
import type { CalendarItem } from './build-items';
import { ItemChip } from './item-chip';

const MAX_PER_DAY = 4;
const MAX_BARS = 3;
const STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

// Deadlines first, so weekly classes never push them into "+N more"; then by time.
const dueFirst = (a: CalendarItem, b: CalendarItem) => Number(b.isMarker) - Number(a.isMarker) || a.startsAt.getTime() - b.startsAt.getTime();
const color = (i: CalendarItem) => ({ '--c': i.color }) as CSSProperties;

/**
 * Laptop: a grid of titled chips; the day number opens that day.
 * Phone (compact): bars for time blocks and rings for due items, never cut-off text; tapping a day selects it.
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
  onToggle: (i: CalendarItem, done: boolean) => void;
  onDay: (date: string) => void;
}) {
  const { from, to, month, today, selected, compact, byDate, tz, onOpen, onToggle, onDay } = props;
  const dates = dateRange(from, to);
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
          const due = items.filter((i) => i.isMarker);
          const blocks = items.filter((i) => !i.isMarker);
          const label = `${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}${date === today ? ', today' : ''}${items.length ? `, ${items.length} item${items.length === 1 ? '' : 's'}` : ''}`;
          return (
            <button key={date} type="button" className={cls} aria-label={label} aria-pressed={date === selected} aria-current={date === today ? 'date' : undefined} data-date={date} tabIndex={date === stop ? 0 : -1} onKeyDown={(e) => move(e, date)} onClick={() => onDay(date)}>
              <span className="day-num">{Number(date.slice(8))}</span>
              <span className="marks" aria-hidden>
                {due.length > 0 && (
                  <span className="dots">
                    {due.slice(0, 4).map((i) => <span key={i.key} className={`dot${i.isCompleted ? ' done' : ''}`} style={color(i)} />)}
                  </span>
                )}
                {blocks.slice(0, MAX_BARS).map((i) => <span key={i.key} className={`bar${i.isCompleted ? ' done' : ''}`} style={color(i)} />)}
                {blocks.length > MAX_BARS && <span className="more-marks">+{blocks.length - MAX_BARS}</span>}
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
              <ItemChip key={i.key} item={i} date={date} tz={tz} onOpen={onOpen} onToggle={onToggle} />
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
