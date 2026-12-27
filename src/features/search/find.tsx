import { Fragment, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { selectAll } from '../../../shared/select-all';
import type { CalendarData } from '../../lib/build-items';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { useCached } from '../../lib/cache';
import { useHiddenItems } from '../../lib/data-events';
import { navigate, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { OWN_KEYS, useMediaQuery } from '../../lib/use-media-query';
import { useProfile } from '../../lib/use-profile';
import { DayResult, dayRows } from './day-result';
import { buildEntries, matchEntries } from './find-matches';

const SHOWN = 50;
const optionId = (i: number) => `find-option-${i}`;

async function loadEverything(): Promise<CalendarData> {
  const [classes, coursework, events, completions] = await Promise.all([
    selectAll((from, to) => supabase.from('classes').select('*, class_patterns(*)').order('id').range(from, to)),
    selectAll((from, to) => supabase.from('coursework').select('*').order('id').range(from, to)),
    selectAll((from, to) => supabase.from('events').select('*').order('id').range(from, to)),
    selectAll((from, to) => supabase.from('occurrence_completions').select('*').order('id').range(from, to)),
  ]);
  return { classes, coursework, events, completions };
}

export function Find() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inField = e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]');
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || inField || document.querySelector('[role=dialog]')) return;
      e.preventDefault();
      trigger.current?.focus({ preventScroll: true });
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <button ref={trigger} type="button" className="icon-button" aria-label="Find" aria-keyshortcuts="/" title="Find" onClick={() => setOpen(true)}><Icon name="search" /></button>
      {open && <FindSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function FindSheet({ onClose }: { onClose: () => void }) {
  const tz = useProfile()?.timezone;
  const view = useSearchParams().get('view') ?? 'month';
  const { data, error } = useCached('find:days', loadEverything, { keep: 1 });
  const gone = useHiddenItems();
  const ownKeys = useMediaQuery(OWN_KEYS);
  const [now] = useState(() => new Date());
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  const entries = useMemo(() => (data && tz ? buildEntries(data, { tz, now, view }) : null), [data, tz, now, view]);
  const found = useMemo(() => matchEntries(entries ?? [], query).filter((e) => !gone.has(e.id)), [entries, query, gone]);
  const days = useMemo(() => (data && tz ? dayRows(query, data, { tz, now, view, gone }) : []), [data, tz, query, now, view, gone]);
  const all = useMemo(() => {
    const listed = new Set(days.map((row) => row.kind === 'item' && row.item.key));
    return [...days, ...found.filter((entry) => !listed.has(entry.key))];
  }, [days, found]);
  const shown = all.slice(0, SHOWN);
  const current = Math.min(active, shown.length - 1);

  const visit = ({ href }: { href: string }) => {
    onClose();
    navigate(href);
  };
  const search = (text: string) => {
    setQuery(text);
    setActive(0);
    list.current?.scrollTo(0, 0);
  };
  const highlight = (i: number) => {
    setActive(i);
    document.getElementById(optionId(i))?.scrollIntoView({ block: 'nearest' });
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.nativeEvent.isComposing || !shown.length || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Enter') visit(shown[current]);
    else highlight(Math.min(Math.max(current + (e.key === 'ArrowDown' ? 1 : -1), 0), shown.length - 1));
  };

  const asked = query.trim();
  const problem = !entries && error;
  const count = `${all.length} result${all.length === 1 ? '' : 's'}`;
  const note = problem || (asked && (
    !entries ? 'Loading…'
      : !all.length ? `Nothing matches “${asked}”.`
        : all.length > SHOWN ? `First ${SHOWN} of ${all.length}. Type more to narrow it down.` : ''
  ));

  return (
    <Modal title="Find" className="find-sheet" onClose={onClose}>
      <input
        type="text"
        role="combobox"
        aria-label="Find"
        aria-expanded={shown.length > 0}
        aria-controls="find-list"
        aria-autocomplete="list"
        aria-activedescendant={shown.length ? optionId(current) : undefined}
        placeholder="Class, coursework, event or day…"
        autoFocus
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        inputMode={ownKeys ? 'none' : undefined}
        value={query}
        onChange={(e) => search(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {shown.length > 0 && (
        <ul id="find-list" ref={list} className="find-list" role="listbox" aria-label="Results">
          {shown.map((entry, i) => {
            const shared = { id: optionId(i), selected: i === current, onClick: () => visit(entry) };
            if ('kind' in entry) return <DayResult key={entry.key} row={entry} tz={tz!} now={now} {...shared} />;
            return (
              <Fragment key={entry.key}>
                {i === days.length && days[0]?.kind === 'day' && <li className="find-others" role="presentation" aria-hidden>Other matches</li>}
                <li id={shared.id} role="option" aria-selected={shared.selected} className={`agenda-item${entry.done ? ' done' : ''}`} style={{ '--c': entry.color } as CSSProperties} onClick={shared.onClick}>
                  <span className="edge" />
                  <span className="agenda-open">
                    <span className="what">
                      <span className="title"><span className="ink">{entry.title}</span>{entry.done && <span className="sr-only">, done</span>}</span>
                      <span className="meta">{entry.detail}</span>
                    </span>
                  </span>
                </li>
              </Fragment>
            );
          })}
        </ul>
      )}
      <p className={note ? 'find-note' : 'sr-only'} role="status">{note || (asked && count)}</p>
    </Modal>
  );
}
