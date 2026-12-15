import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import { todayIn } from '../../../shared/time';
import { navigate, useSearchParams, Link } from '../../lib/router';
import { updateProfile, useProfile } from '../../lib/use-profile';
import { buildItems, groupByDate, ITEM_TYPES, type CalendarItem } from './build-items';
import { ItemPopup } from './item-popup';
import { ListView } from './list-view';
import { MonthView } from './month-view';
import { rangeTitle, step, visibleRange, type View } from './range';
import { useCalendarData } from './use-calendar-data';

const TYPE_LABELS: Record<string, string> = { class: 'Classes', assignment: 'Assignments', quiz: 'Quizzes', exam: 'Exams', project: 'Projects', event: 'Events' };

export function CalendarPage() {
  const profile = useProfile();
  const tz = profile?.timezone ?? 'America/New_York';
  const params = useSearchParams();
  const today = todayIn(tz);
  const view = (['month', 'week', 'day'].includes(params.get('view') ?? '') ? params.get('view') : 'month') as View;
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '') ? params.get('date')! : today;
  const { from, to } = visibleRange(view, anchor);
  const { data, error, reload } = useCalendarData(from, to, profile?.timezone);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const openParam = params.get('open');
  // Notification and toast links open an item with ?open=<item key>.
  useEffect(() => setSelectedKey(openParam), [openParam]);
  const hidden = useMemo(() => profile?.hidden_types ?? [], [profile?.hidden_types]);

  const items = useMemo(() => (data ? buildItems(data, from, to, tz, hidden) : []), [data, from, to, tz, hidden]);
  const byDate = useMemo(() => groupByDate(items, from, to, tz), [items, from, to, tz]);
  const selected = items.find((i) => i.key === selectedKey) ?? null;

  const go = (v: View, d: string) => navigate(`/?view=${v}&date=${d}`);
  const touchX = useRef<number | null>(null);
  const onTouchStart = (e: TouchEvent) => (touchX.current = e.touches[0].clientX);
  const onTouchEnd = (e: TouchEvent) => {
    if (touchX.current === null) return;
    const dx = e.changedTouches[0].clientX - touchX.current;
    touchX.current = null;
    if (Math.abs(dx) > 60) go(view, step(view, anchor, dx < 0 ? 1 : -1));
  };
  const toggle = (type: string) =>
    void updateProfile({ hidden_types: hidden.includes(type) ? hidden.filter((t) => t !== type) : [...hidden, type] });
  const open = (i: CalendarItem) => setSelectedKey(i.key);

  if (!profile) return null;
  return (
    <div onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="cal-bar">
        <button type="button" aria-label="Previous" onClick={() => go(view, step(view, anchor, -1))}>‹</button>
        <button type="button" onClick={() => go(view, today)}>Today</button>
        <button type="button" aria-label="Next" onClick={() => go(view, step(view, anchor, 1))}>›</button>
        <h2 className="cal-title">{rangeTitle(view, anchor)}</h2>
        <div className="seg">
          {(['month', 'week', 'day'] as View[]).map((v) => (
            <button key={v} type="button" aria-pressed={v === view} onClick={() => go(v, anchor)}>{v[0].toUpperCase() + v.slice(1)}</button>
          ))}
        </div>
      </div>
      <div className="cal-bar small">
        {ITEM_TYPES.map((t) => (
          <label key={t} className="toggle">
            <input type="checkbox" checked={!hidden.includes(t)} onChange={() => toggle(t)} /> {TYPE_LABELS[t]}
          </label>
        ))}
        <span className="spacer" />
        <Link to="/events/new">+ Event</Link>
        <Link to="/coursework/new">+ Coursework</Link>
      </div>
      {error && <p className="error">{error}</p>}
      {view === 'month' ? (
        <MonthView from={from} to={to} month={anchor.slice(0, 7)} today={today} byDate={byDate} tz={tz} onOpen={open} onDay={(d) => go('day', d)} />
      ) : (
        <ListView from={from} to={to} today={today} byDate={byDate} tz={tz} onOpen={open} onDay={view === 'week' ? (d) => go('day', d) : undefined} />
      )}
      {selected && <ItemPopup item={selected} tz={tz} onClose={() => setSelectedKey(null)} onChanged={reload} />}
    </div>
  );
}
