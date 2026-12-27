import { Fragment, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { selectAll } from '../../../shared/select-all';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { useCached } from '../../lib/cache';
import { useHiddenItems } from '../../lib/data-events';
import { navigate, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { OWN_KEYS, useMediaQuery } from '../../lib/use-media-query';
import { useProfile } from '../../lib/use-profile';
import { findEntries, type Guess } from './close-matches';
import { buildEntries, type Entry, type FindData } from './find-matches';

const SHOWN = 50;
const optionId = (i: number) => `find-option-${i}`;

async function loadEverything(): Promise<FindData> {
  const [classes, coursework, events, completions] = await Promise.all([
    selectAll((from, to) => supabase.from('classes').select('id, name, location, color, start_date, end_date, class_patterns(kind, weekdays, start_time, end_time, location)').order('id').range(from, to)),
    selectAll((from, to) => supabase.from('coursework').select('id, class_id, kind, title, due_at, duration_minutes, details, is_completed').order('id').range(from, to)),
    selectAll((from, to) => supabase.from('events').select('id, title, starts_at, duration_minutes, repeat, weekdays, repeat_until, timezone, color, location, notes, is_completed').order('id').range(from, to)),
    selectAll((from, to) => supabase.from('occurrence_completions').select('event_id, occurrence_date').not('event_id', 'is', null).order('id').range(from, to)),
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

function GuessNote({ words }: { words: Guess[] }) {
  return <>Showing “{words.map((word, i) => <Fragment key={i}>{i > 0 && ' '}{word.meant ? <span className="pencil-line find-fix">{word.meant}</span> : word.typed}</Fragment>)}”.</>;
}

function FindSheet({ onClose }: { onClose: () => void }) {
  const tz = useProfile()?.timezone;
  const view = useSearchParams().get('view') ?? 'month';
  const { data, error } = useCached('find', loadEverything, { keep: 1 });
  const gone = useHiddenItems();
  const ownKeys = useMediaQuery(OWN_KEYS);
  const [now] = useState(() => new Date());
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);

  const entries = useMemo(() => (data && tz ? buildEntries(data, { tz, now, view }) : null), [data, tz, now, view]);
  const result = useMemo(() => findEntries((entries ?? []).filter((e) => !gone.has(e.id)), query), [entries, query, gone]);
  const { found } = result;
  const guessed = result.kind === 'close' ? result.words : null;
  const shown = found.slice(0, SHOWN);
  const current = Math.min(active, shown.length - 1);

  const visit = (entry: Entry) => {
    onClose();
    navigate(entry.href);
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
  const count = `${found.length} result${found.length === 1 ? '' : 's'}`;
  const note = problem || (asked && (
    !entries ? 'Loading…'
      : !found.length ? `Nothing matches “${asked}”.`
        : found.length > SHOWN ? `First ${SHOWN} of ${found.length}. Type more to narrow it down.` : ''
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
        placeholder="Class, coursework or event…"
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
          {shown.map((entry, i) => (
            <li key={entry.key} id={optionId(i)} role="option" aria-selected={i === current} className={`agenda-item${entry.done ? ' done' : ''}`} style={{ '--c': entry.color } as CSSProperties} onClick={() => visit(entry)}>
              <span className="edge" />
              <span className="agenda-open">
                <span className="what">
                  <span className="title"><span className="ink">{entry.title}</span>{entry.done && <span className="sr-only">, done</span>}</span>
                  <span className="meta">{entry.detail}</span>
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className={guessed ? 'find-note find-guess' : note ? 'find-note' : 'sr-only'} role="status">
        {guessed ? <><GuessNote words={guessed} /><span className="sr-only"> {count}.</span>{note && ` ${note}`}</> : note || (asked && count)}
      </p>
    </Modal>
  );
}
