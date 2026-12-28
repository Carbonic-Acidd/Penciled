import { todayIn, utcToZoned } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { formatDate } from '../../lib/format';
import { emptyDayTimes } from './empty-day-times';

type Props = { date: string; tz: string; hidden: string[]; onAdd: (date: string, start: string, end: string) => void };

export function EmptyDay({ date, tz, hidden, onAdd }: Props) {
  if (hidden.length) return <p className="agenda-empty">Hidden here: {hidden.join(', ')}</p>;
  const add = () => {
    const { start, end } = emptyDayTimes(date, todayIn(tz), utcToZoned(new Date(), tz).time);
    onAdd(date, start, end);
  };
  return (
    <div className="agenda-empty">
      <p>Nothing planned</p>
      <button type="button" className="empty-row" onClick={add}>
        <Icon name="plus" size={18} />
        Add something<span className="sr-only"> on {formatDate(date, { weekday: 'long', month: 'short', day: 'numeric' })}</span>
      </button>
    </div>
  );
}
