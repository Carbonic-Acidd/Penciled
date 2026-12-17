import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { QuickAddPlan, QuickAddResult } from '../../../shared/quick-add';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { Toast } from '../../components/toast';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { formatDate, formatWallTime } from '../../lib/format';
import { Link, navigate, usePath, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';

type SpeechCtor = new () => { lang: string; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onend: () => void; start: () => void };
const Speech = (window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: SpeechCtor }).webkitSpeechRecognition;

/** Chips for what a quick add would do: type, class, when, place (or "Mark done", the item, its date). Filled-from-past fields are dashed. */
function previewChips(p: QuickAddPlan): { text: string; filled: boolean }[] {
  if (p.action === 'done') {
    return [
      { text: 'Mark done', filled: false },
      { text: p.title.match(/^[A-Za-z]{2,5}\s*\d{4}/)?.[0] ?? p.title, filled: false },
      { text: formatDate(p.date), filled: false },
    ];
  }
  const mins = Number(p.time.slice(0, 2)) * 60 + Number(p.time.slice(3, 5)) + (p.durationMinutes ?? 0);
  const end = p.durationMinutes ? `–${formatWallTime(`${Math.floor(mins / 60) % 24}:${mins % 60}`)}` : '';
  const when = `${p.type === 'coursework' && p.kind !== 'exam' ? 'due ' : ''}${formatDate(p.date)}, ${formatWallTime(p.time)}${end}`;
  return [
    { text: p.kind[0].toUpperCase() + p.kind.slice(1), filled: false },
    p.class && { text: p.class.name.match(/^[A-Za-z]{2,5}\s*\d{4}/)?.[0] ?? p.class.name, filled: false },
    { text: when, filled: p.filled.includes('time') || p.filled.includes('duration') },
    p.location && { text: p.location, filled: p.filled.includes('location') },
  ].filter((c) => !!c);
}

/**
 * The one way to add: a sheet with a sentence field (typed or spoken) and links to the manual forms.
 * "fab" is the phone's floating button; "sidebar" is the laptop's button, which also answers the N key.
 * One sentence → one item, written immediately, with an Undo toast.
 */
export function QuickAdd({ variant, hidden = false }: { variant: 'fab' | 'sidebar'; hidden?: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  // The pencil underline draws under the sentence while it has focus.
  const [focused, setFocused] = useState(false);
  const [result, setResult] = useState<QuickAddResult | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<QuickAddPlan | null>(null);
  const path = usePath();
  const params = useSearchParams();
  // Manual forms start on the calendar's selected day.
  const date = path === '/' && params.get('date');
  const dateQuery = date ? `?date=${date}` : '';
  const close = useCallback(() => {
    setResult(null);
    setMessage('');
  }, []);
  const closeSheet = useCallback(() => {
    setOpen(false);
    setError('');
  }, []);
  // Going to another page (a manual form link, Back) closes the sheet.
  useEffect(closeSheet, [path, closeSheet]);

  // Live preview (rule parser, writes nothing) after a short pause in typing; a stale answer is dropped.
  useEffect(() => {
    const sentence = text.trim();
    if (sentence.length < 3) return setPreview(null);
    let stale = false;
    const timer = setTimeout(() => {
      api<QuickAddPlan>('/api/quick-add', { text: sentence, preview: true })
        .then((p) => !stale && setPreview(p))
        .catch(() => !stale && setPreview(null));
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [text]);

  useEffect(() => {
    if (variant !== 'sidebar') return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [variant]);

  async function add(sentence: string) {
    if (!sentence.trim()) return;
    setError('');
    setResult(null);
    // Close the sheet at once so you can move on (the field stays usable for the next sentence); the toast follows the request. A failure brings the sentence back.
    setOpen(false);
    setText('');
    setMessage('Adding…');
    try {
      const r = await api<QuickAddResult>('/api/quick-add', { text: sentence });
      setMessage('');
      setResult(r);
      notifyDataChanged();
    } catch (e) {
      setMessage('');
      setText(sentence);
      setError((e as Error).message);
      setOpen(true);
    }
  }

  async function undo() {
    if (!result) return;
    const table = result.type === 'event' ? 'events' : 'coursework';
    const column = result.type === 'class' ? 'class_id' : 'event_id';
    // Done → revert the completion (per date for classes and weekly events); add → delete the new item.
    const { error } = result.action === 'done'
      ? result.perOccurrence
        ? await supabase.from('occurrence_completions').delete().eq(column, result.id).eq('occurrence_date', result.date)
        : await supabase.from(table).update({ is_completed: false, completed_at: null }).eq('id', result.id)
      : await supabase.from(table).delete().eq('id', result.id).eq('source', 'quick_add').eq('is_edited', false);
    setResult(null);
    setMessage(error ? error.message : result.action === 'done' ? 'Not done again.' : 'Removed.');
    notifyDataChanged();
  }

  function listen() {
    if (!Speech) return;
    const rec = new Speech();
    rec.lang = 'en-US';
    rec.onresult = (e) => {
      const said = e.results[0][0].transcript;
      setText(said);
      void add(said);
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  return (
    <>
      {variant === 'fab'
        ? !hidden && <button type="button" className="fab" aria-label="Add" onClick={() => setOpen(true)}><Icon name="plus" size={26} /></button>
        : (
          <button type="button" className="add-anything" onClick={() => setOpen(true)}>
            <span className="plus"><Icon name="plus" size={18} /></span>Add anything<kbd aria-hidden>N</kbd>
          </button>
        )}
      {open && (
        <Modal title="Add" onClose={closeSheet}>
          <form className={`add-form${focused ? ' pencil-line' : ''}`} onSubmit={(e: FormEvent) => (e.preventDefault(), void add(text))}>
            <input
              className="add-input"
              aria-label="Quick add"
              placeholder="Lunch with Sam Fri at noon"
              autoFocus
              enterKeyHint="done"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
            />
            <div className="in-field">
              {Speech && (
                <button type="button" className={`icon-button${listening ? ' listening' : ''}`} aria-label="Speak" disabled={listening} onClick={listen}>
                  <Icon name="mic" />
                </button>
              )}
              <button type="submit" className="icon-button go" aria-label="Add" disabled={!text.trim()}><Icon name="up" /></button>
            </div>
          </form>
          {/* The error comes with a freshly opened sheet, so it's an alert; the hint/preview region stays mounted so changes are announced. */}
          {error && <p className="add-hint error" role="alert">{error}</p>}
          <div aria-live="polite">
            {error ? null : !preview ? (
              <p className="add-hint">Say it how you’d text it. Missing details come from similar past events.</p>
            ) : (
              <p className="add-hint add-preview">
                {previewChips(preview).map((c, i) => <span key={i} className={`tag${c.filled ? ' filled' : ''}`}>{c.text}</span>)}
                {preview.action === 'add' && preview.filled.some((f) => f !== 'color') && <span className="small">Dashed ones are filled in from past events</span>}
              </p>
            )}
          </div>
          <div className="add-manual">
            <Link to={`/events/new${dateQuery}`} className="btn"><Icon name="calendar" size={18} />Event</Link>
            <Link to={`/coursework/new${dateQuery}`} className="btn"><Icon name="check" size={18} />Coursework</Link>
          </div>
        </Modal>
      )}
      {(result || message) && (
        <Toast onClose={close}>
          {result ? (
            <span>
              <button type="button" className="link" onClick={() => (navigate(result.url), close())}>{result.action === 'done' ? result.summary : `Added ${result.summary}`}</button>
              {result.filled.length > 0 && <span className="muted"><br />Filled in from past events: {result.filled.join(', ')}</span>}
            </span>
          ) : (
            <span>{message}</span>
          )}
          {result && <button type="button" className="toast-action" onClick={undo}>Undo</button>}
        </Toast>
      )}
    </>
  );
}
