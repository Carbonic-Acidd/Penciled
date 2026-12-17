import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { QuickAddPlan, QuickAddResult } from '../../../shared/quick-add';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { Toast } from '../../components/toast';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { eraseItem } from '../../lib/erase';
import { formatDate, formatWallTime } from '../../lib/format';
import { landItem } from '../../lib/land';
import { Link, navigate, usePath, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { trackVisualViewport } from '../../lib/visual-viewport';
import { VoiceLine } from './voice-line';

type SpeechResults = { length: number; [i: number]: { isFinal: boolean; 0: { transcript: string } } };
type SpeechCtor = new () => {
  lang: string;
  interimResults: boolean;
  onresult: (e: { results: SpeechResults }) => void;
  onend: () => void;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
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
  // The sentence being added: the toast shows the pencil drawing until the answer lands.
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<QuickAddPlan | null>(null);
  // Voice: stop() ends listening and adds what was heard, cancel() drops it; heardAt drives the voice line.
  const voice = useRef<{ stop: () => void; cancel: () => void } | null>(null);
  const heardAt = useRef(0);
  const path = usePath();
  const params = useSearchParams();
  // Manual forms start on the calendar's selected day.
  const date = path === '/' && params.get('date');
  const dateQuery = date ? `?date=${date}` : '';
  const close = useCallback(() => {
    setResult(null);
    setMessage('');
    setPending('');
  }, []);
  const closeSheet = useCallback(() => {
    voice.current?.cancel();
    setOpen(false);
    setError('');
  }, []);
  // Going to another page (a manual form link, Back) closes the sheet.
  useEffect(closeSheet, [path, closeSheet]);
  // Phone: the sheet sits on top of the keyboard (see .add-sheet), following it as it opens and closes.
  useEffect(() => (open && variant === 'fab' ? trackVisualViewport() : undefined), [open, variant]);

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
    setMessage('');
    setPending(sentence.trim());
    try {
      const r = await api<QuickAddResult>('/api/quick-add', { text: sentence });
      setPending('');
      setResult(r);
      notifyDataChanged();
      // The new item flies from the toast's check into its place once the calendar redraws with it.
      if (r.action === 'add') void landItem(r.id, r.title, () => document.querySelector('.toast .added-check'));
    } catch (e) {
      setPending('');
      setText(sentence);
      setError((e as Error).message);
      setOpen(true);
    }
  }

  async function undo() {
    if (!result) return;
    const table = result.type === 'event' ? 'events' : 'coursework';
    const column = result.type === 'class' ? 'class_id' : 'event_id';
    // Undoing an add: the toast goes and an eraser rubs the new item off the calendar first.
    if (result.action === 'add') setResult(null);
    const restore = result.action === 'add' ? await eraseItem(result.id) : () => {};
    // Done → revert the completion (per date for classes and weekly events); add → delete the new item.
    const { error } = result.action === 'done'
      ? result.perOccurrence
        ? await supabase.from('occurrence_completions').delete().eq(column, result.id).eq('occurrence_date', result.date)
        : await supabase.from(table).update({ is_completed: false, completed_at: null }).eq('id', result.id)
      : await supabase.from(table).delete().eq('id', result.id).eq('source', 'quick_add').eq('is_edited', false);
    if (error) restore();
    setResult(null);
    setMessage(error ? error.message : result.action === 'done' ? 'Not done again.' : '');
    notifyDataChanged();
  }

  // Words show in the field as they are heard; the sentence is added when speech ends (a pause, or the mic tapped again).
  function listen() {
    if (!Speech) return;
    const rec = new Speech();
    rec.lang = 'en-US';
    rec.interimResults = true;
    let said = '';
    let done = false;
    const send = () => {
      if (done) return;
      done = true;
      voice.current = null;
      if (said.trim()) void add(said);
    };
    rec.onresult = (e) => {
      said = Array.from({ length: e.results.length }, (_, i) => e.results[i][0].transcript).join('');
      heardAt.current = performance.now();
      setText(said);
      if (e.results[e.results.length - 1].isFinal) send();
    };
    rec.onend = () => {
      setListening(false);
      send();
    };
    voice.current = { stop: () => rec.stop(), cancel: () => ((done = true), (voice.current = null), rec.abort()) };
    // The keyboard goes away so the words have the room.
    (document.activeElement as HTMLElement | null)?.blur();
    setText('');
    setError('');
    setListening(true);
    rec.start();
  }

  return (
    <>
      {variant === 'fab'
        ? !hidden && <button type="button" className={`fab${open ? ' open' : ''}`} aria-label="Add" onClick={() => setOpen(true)}><Icon name="plus" size={26} /></button>
        : (
          <button type="button" className={`add-anything${open ? ' open' : ''}`} onClick={() => setOpen(true)}>
            <span className="plus"><Icon name="plus" size={18} /></span>Add anything<kbd aria-hidden>N</kbd>
          </button>
        )}
      {open && (
        <Modal title="Add" className="add-sheet" onClose={closeSheet}>
          <form className={`add-form${error ? ' add-error' : listening ? ' voice' : focused ? ' pencil-line' : ''}`} onSubmit={(e: FormEvent) => (e.preventDefault(), void add(text))}>
            <input
              className="add-input"
              aria-label="Quick add"
              placeholder={listening ? 'Listening…' : 'Lunch with Sam Fri at noon'}
              readOnly={listening}
              autoFocus
              enterKeyHint="done"
              autoComplete="off"
              value={text}
              onChange={(e) => (setText(e.target.value), setError(''))}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
            />
            <div className="in-field">
              {Speech && (
                <button type="button" className={`icon-button${listening ? ' listening' : ''}`} aria-label={listening ? 'Done speaking' : 'Speak'} onClick={() => (listening ? voice.current?.stop() : listen())}>
                  <Icon name="mic" />
                </button>
              )}
              <button type="submit" className="icon-button go" aria-label="Add" disabled={!text.trim()}><Icon name="up" /></button>
            </div>
            {listening && !error && <VoiceLine heardAt={heardAt} />}
            {error && (
              <svg className="add-scribble" viewBox="0 0 150 10" preserveAspectRatio="none" aria-hidden>
                <path pathLength="100" d="M2 6c8-5 12 4 20 0s10-4 18 0 12 4 20-1 12-3 18 1 12 3 20-1 12-3 18 1 12 2 18-1" />
              </svg>
            )}
          </form>
          {/* The error comes with a freshly opened sheet, so it's an alert; the hint/preview region stays mounted so changes are announced. */}
          {error && <p className="add-hint error" role="alert">{error}</p>}
          <div aria-live="polite">
            {error ? null : listening && !preview ? (
              <p className="add-hint">Say it how you’d text it. Tap the mic when you’re done.</p>
            ) : !preview ? (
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
      {(result || message || pending) && (
        <Toast onClose={close}>
          {pending && !result ? (
            <>
              <span className="penciling" aria-hidden>
                <svg className="line" width="72" height="24" viewBox="0 0 72 24"><path d="M3 18c10-1 20-4 30-6s9 1 4 5c-3 3 1 3 8 1s16-5 24-6" /></svg>
                <svg className="tip" width="20" height="20" viewBox="0 0 20 20">
                  <g transform="rotate(-45 10 10)" stroke="#343434" strokeWidth="1" strokeLinejoin="round">
                    <path d="M1 10 5 7.5v5z" fill="#F6DBA4" />
                    <path d="M1 10 2.6 9v2z" fill="#343434" stroke="none" />
                    <rect x="5" y="7.5" width="10" height="5" fill="#FCD056" />
                    <rect x="15" y="7.5" width="1.6" height="5" fill="#919191" stroke="none" />
                    <rect x="16.6" y="7.5" width="2.4" height="5" rx="1" fill="#F09A92" />
                  </g>
                </svg>
              </span>
              <span className="penciling-copy">
                <strong>Penciling it in…</strong>
                <span className="muted penciling-text">“{pending}”</span>
              </span>
            </>
          ) : result ? (
            <span className="added">
              <svg className="added-check" width="28" height="28" viewBox="0 0 30 30" aria-hidden>
                <path className="blob" d="M15 2.5c7 0 12.5 4.6 12.5 12S22.3 27.5 15 27.5 2.5 22 2.5 15.2 8 2.5 15 2.5z" />
                <path className="mark" d="M9 15.5l4 4 8-9" />
              </svg>
              <span>
              <button type="button" className="link" onClick={() => (navigate(result.url), close())}>{result.action === 'done' ? result.summary : `Added ${result.summary}`}</button>
              {result.filled.length > 0 && <span className="muted"><br />Filled in from past events: {result.filled.join(', ')}</span>}
              </span>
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
