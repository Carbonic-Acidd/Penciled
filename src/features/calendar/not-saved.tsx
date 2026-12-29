import { dateRange } from '../../../shared/time';
import { formatDate, WEEKDAY_NAMES } from '../../lib/format';
import type { View } from './range';
import type { DateSpan } from './saved-ahead';

const monthYear = (date: string) => formatDate(date, { month: 'long', year: 'numeric' }).replace(' ', '\u00a0');
const RULES = Array.from({ length: 8 }, (_, i) => i);

function UnfinishedPage({ view, from, to, month, today }: { view: View; from: string; to: string; month: string; today: string }) {
  return (
    <div className="unsaved-page" aria-hidden="true">
      {view === 'month' && WEEKDAY_NAMES.map((d) => (
        <span key={d} className="unsaved-weekday">{d[0]}<span>{d.slice(1)}</span></span>
      ))}
      {dateRange(from, to).map((date) => (
        <div key={date} className={`unsaved-cell${date === today ? ' today' : ''}`}>
          {view === 'month' ? (
            date.startsWith(month) && <span className="unsaved-num">{Number(date.slice(8))}</span>
          ) : (
            <>
              <span className="unsaved-date">{formatDate(date, { weekday: 'short' })} <span>{formatDate(date, { month: 'short', day: 'numeric' })}</span></span>
              {RULES.map((n) => <span key={n} className="unsaved-rule" />)}
            </>
          )}
        </div>
      ))}
    </div>
  );
}

export const NOT_SAVED_YET = 'You’re offline, and this isn’t saved yet.';

export function NotSaved({ saved, ...page }: { view: View; from: string; to: string; month: string; today: string; saved: DateSpan | null }) {
  return (
    <div className={`unsaved unsaved-${page.view}`}>
      <UnfinishedPage {...page} />
      <section className="not-saved">
        <h2>{saved && page.from < saved.from ? 'You’re offline, and this is too far back.' : NOT_SAVED_YET}</h2>
        <p>{saved ? `This device has ${monthYear(saved.from)} to ${monthYear(saved.to)}.` : 'Open the calendar online once to keep it on this device.'}</p>
        <p>It fills in when you’re back online.</p>
      </section>
    </div>
  );
}
