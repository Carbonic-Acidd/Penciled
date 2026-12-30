import { formatDate } from '../../lib/format';
import { numberAt, weeklyTitles } from './weekly-work';

export function WeekPicker({ title, weeks, skipped, onSkip }: {
  title: string;
  weeks: string[];
  skipped: ReadonlySet<string>;
  onSkip: (skipped: ReadonlySet<string>) => void;
}) {
  const kept = weeks.filter((date) => !skipped.has(date));
  const titles = weeklyTitles(title, kept.length);
  const counts = !!titles[0] && numberAt(titles[0]) !== null;
  const toggle = (date: string) => {
    const next = new Set(skipped);
    if (!next.delete(date)) next.add(date);
    onSkip(next);
  };
  return (
    <div className="week-picker">
      <div className="weeks" role="group" aria-label="Weeks it’s due">
        {weeks.map((date) => {
          const at = kept.indexOf(date);
          const name = titles[at];
          return (
            <button key={date} type="button" aria-pressed={at >= 0} aria-label={`${formatDate(date, { month: 'short', day: 'numeric' })}, ${name || formatDate(date, { weekday: 'long' })}`} onClick={() => toggle(date)}>
              <span className="week-date">{formatDate(date, { month: 'short', day: 'numeric' })}</span>
              {counts && <span className="week-number">{name ? numberAt(name) : ''}</span>}
            </button>
          );
        })}
      </div>
      <p className="weeks-note" role="status">
        {kept.length} due{counts && kept.length > 1 && `, ${titles[0]} to ${titles[titles.length - 1]}`}. Tap a week to {kept.length ? 'skip it' : 'add it back'}.
        {!counts && titles[0] && ' End the title with a number to count up.'}
      </p>
    </div>
  );
}
