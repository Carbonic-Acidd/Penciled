import { formatDate } from '../../lib/format';

export function TodayLeaf({ today, onToday }: { today: string; onToday?: () => void }) {
  const leaf = (
    <span className="leaf" aria-hidden>
      <span className="band">{formatDate(today, onToday ? { month: 'short' } : { weekday: 'short' })}</span>
      <span className="num">{Number(today.slice(8))}</span>
    </span>
  );
  if (onToday) {
    return <button type="button" className="cal-leaf" aria-keyshortcuts="T" aria-label={`Today, ${formatDate(today, { month: 'short', day: 'numeric' })}`} onClick={onToday}>{leaf}</button>;
  }
  return (
    <p className="cal-leaf now">
      <span className="sr-only">Today is {formatDate(today, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
      {leaf}
    </p>
  );
}
