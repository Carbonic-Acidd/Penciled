import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { QUICK_ADD_CLAIM_STALE_MS, QUICK_ADD_UNDO_MS, quickAddResultSchema, type QuickAddResult } from '../../../shared/quick-add';
import { undoBatch, type Erase } from '../../../shared/quick-add-undo';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { SketchKeyboard } from '../../components/sketch-keyboard/sketch-keyboard';
import { Toast, announce } from '../../components/toast';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { isNetworkError, isOnline, onBackOnline } from '../../lib/online';
import { cancel, enqueue, flushOutbox, isWaiting, useOutbox, waiting, type Queued, type TakeBack } from '../../lib/outbox';
import { eraseItem } from '../../lib/erase';
import { landItem } from '../../lib/land';
import { Link, navigate, usePath, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { OWN_KEYS, useMediaQuery } from '../../lib/use-media-query';
import { trackVisualViewport } from '../../lib/visual-viewport';
import { isClosing, morphClose, morphOpen } from './fab-morph';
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

/** The + while a sentence is being added: the logo's squiggle, penciled over and over. */
function Squig({ size }: { size: number }) {
  return <svg className="squig" width={size} height={size} viewBox="0 0 30 30" aria-hidden><path d="M4 18c3-1 4-8 8-8s3 9 7 9 4-7 7-8" /></svg>;
}

type Batch = { kind: 'found'; result: QuickAddResult } | { kind: 'gone' } | { kind: 'unreachable' };

const NOT_A_UUID = '22P02';

async function loadBatch(id: string): Promise<Batch> {
  const since = new Date(Date.now() - QUICK_ADD_UNDO_MS).toISOString();
  const { data, error } = await supabase.from('quick_add_batches').select('result').eq('id', id).gte('created_at', since).is('undone_at', null).maybeSingle();
  if (error && error.code !== NOT_A_UUID) return { kind: 'unreachable' };
  const parsed = quickAddResultSchema.safeParse(data?.result);
  return parsed.success ? { kind: 'found', result: parsed.data } : { kind: 'gone' };
}

const erase: Erase = async (ids) => {
  const restores = await Promise.all(ids.map((id) => eraseItem(id)));
  return () => restores.forEach((restore) => restore());
};

const MAYBE_IN = 'It may have gone in already. Check the calendar.';
const RETRY_MS = 5_000;
const MAX_RETRY_MS = 300_000;
const outboxFlusher = { run: () => {} };

async function takeBackQueued(q: Queued): Promise<{ outcome: TakeBack; message: string }> {
  const { data, error } = await supabase.from('quick_add_batches').select('result, created_at').eq('request_id', q.id).maybeSingle();
  if (error) return { outcome: 'later', message: '' };
  const stale = (since: string | undefined) => !!since && Date.now() - Date.parse(since) > QUICK_ADD_CLAIM_STALE_MS;
  if (!data) return { outcome: stale(q.sentAt) ? 'done' : 'later', message: '' };
  if (!data.result) return stale(data.created_at) ? { outcome: 'done', message: MAYBE_IN } : { outcome: 'later', message: '' };
  const parsed = quickAddResultSchema.safeParse(data.result);
  if (!parsed.success) return { outcome: 'done', message: MAYBE_IN };
  const { message, failed } = await undoBatch(supabase, parsed.data, erase);
  if (!failed) return { outcome: 'done', message };
  return Date.now() - Date.parse(data.created_at) > QUICK_ADD_UNDO_MS ? { outcome: 'done', message: 'Couldn’t take that one back. Check the calendar.' } : { outcome: 'later', message: '' };
}

/** The visible add button (the phone's + or the laptop sidebar's), where a new item's stroke starts. */
const addButton = () => [...document.querySelectorAll('.fab, .add-anything .plus')].find((el) => el.getClientRects().length > 0) ?? null;

/**
 * The one way to add: a sheet with a sentence field (typed or spoken) and links to the manual forms.
 * "fab" is the phone's floating button; "sidebar" is the laptop's button, which also answers the N key.
 * One sentence → everything it asks for (one item, several, or every day of a stretch), written immediately, with one Undo.
 */
export function QuickAdd({ variant, hidden = false }: { variant: 'fab' | 'sidebar'; hidden?: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  // The pencil underline draws under the sentence while it has focus.
  const [focused, setFocused] = useState(false);
  const [result, setResult] = useState<QuickAddResult | null>(null);
  const [message, setMessage] = useState('');
  // The sentence being added: the + pencils a squiggle until the new item flies out of it.
  const [pending, setPending] = useState('');
  // The added item's color: the Undo button is filled with it.
  const [color, setColor] = useState('');
  // The toast names the fields copied from past events, but not the color: it already shows on the check and Undo.
  const shownFilled = result?.filled.filter((f) => f !== 'color') ?? [];
  const items = result ? result.items ?? [result] : [];
  const details = result?.details ?? [];
  const assumptions = result?.assumptions ?? [];
  const long = details.length > 0 || assumptions.length > 0;
  const [error, setError] = useState('');
  // A sentence typed offline, waiting on the device to be sent: its toast says so, and its Undo takes it back.
  const [queuedAdd, setQueued] = useState<Queued | null>(null);
  // Only while it's still waiting: once sent (by whichever add sheet sends, the phone's + on a laptop too) it leaves.
  const outbox = useOutbox();
  const queued = queuedAdd && outbox.some((q) => q.id === queuedAdd.id && isWaiting(q)) ? queuedAdd : null;
  const hasError = useRef(false);
  useEffect(() => {
    hasError.current = !!error;
  }, [error]);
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
  const fab = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  // Phones type on the sheet's own notebook keyboard instead of the system one.
  const ownKeys = useMediaQuery(OWN_KEYS);
  // Phone: the sheet's × carries it back down and lands as the + before the sheet goes (fab-morph.ts).
  const shut = useCallback(() => {
    if (!fab.current) return setOpen(false);
    morphClose(fab.current.getBoundingClientRect()).then(() => setOpen(false), () => {});
  }, []);
  // A failed add brings the sheet back; if it is still on its way down, it turns around from where it is.
  const reopen = () => {
    if (fab.current && isClosing()) morphOpen(fab.current.getBoundingClientRect());
    setOpen(true);
  };
  const closeSheet = useCallback(() => {
    voice.current?.cancel();
    shut();
    setError('');
  }, [shut]);
  useLayoutEffect(() => {
    if (!open) return;
    if (fab.current) morphOpen(fab.current.getBoundingClientRect());
    // Not autoFocus: iOS scrolls the page behind to reveal a field focused without preventScroll (WebKit bug 176896).
    const el = input.current;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [open]);
  // The sentence field grows to fit its text (wrapped onto new lines) and shrinks back when it's cleared; past
  // max-height (.add-input) it scrolls. It fits again whenever its width changes (sheet opening, rotation, resize).
  const fitInput = useCallback(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
    el.style.overflowY = el.scrollHeight > el.clientHeight + 1 ? 'auto' : '';
  }, []);
  useLayoutEffect(fitInput, [text, open, fitInput]);
  useEffect(() => {
    const el = input.current;
    if (!open || !el) return;
    let width = el.offsetWidth;
    const ro = new ResizeObserver(() => {
      if (el.offsetWidth === width) return;
      width = el.offsetWidth;
      fitInput();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, fitInput]);
  // Going to another page (a manual form link, Back) closes the sheet.
  useEffect(closeSheet, [path, closeSheet]);
  // Phone: the sheet sits on top of the keyboard (see .add-sheet), following it as it opens and closes.
  useEffect(() => (open && variant === 'fab' ? trackVisualViewport() : undefined), [open, variant]);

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

  // Offline adds wait on the device and are sent in order once there's a connection: when the app starts, comes back
  // online or into view (iOS has no Background Sync). The phone's + is always mounted, so it does the sending.
  useEffect(() => {
    if (variant !== 'fab') return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let delay = RETRY_MS;
    let live = true;
    let last: Promise<void> | undefined;
    const flush = () => {
      if (!live) return;
      clearTimeout(retry);
      const running = flushOutbox(
        (q) => api<QuickAddResult>('/api/quick-add', { text: q.text, typedAt: q.typedAt, requestId: q.id }),
        (_q, r) => {
          notifyDataChanged();
          setColor(r.color ?? '');
          setResult(r);
        },
        (q, e) => {
          setMessage(`Couldn’t add “${q.text}”: ${e}`);
        },
        async (q) => {
          const { outcome, message } = await takeBackQueued(q);
          if (outcome === 'done') {
            notifyDataChanged();
            setMessage(message);
          }
          return outcome;
        },
      );
      if (running === last) return;
      last = running;
      void running.then(() => {
        if (!live) return;
        if (!waiting().length) return void (delay = RETRY_MS);
        if (!isOnline()) return;
        clearTimeout(retry);
        retry = setTimeout(flush, delay);
        delay = Math.min(delay * 2, MAX_RETRY_MS);
      });
    };
    outboxFlusher.run = flush;
    if (isOnline()) flush();
    const onVisible = () => document.visibilityState === 'visible' && isOnline() && flush();
    document.addEventListener('visibilitychange', onVisible);
    const off = onBackOnline(flush);
    return () => {
      live = false;
      clearTimeout(retry);
      outboxFlusher.run = () => {};
      off();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [variant]);

  const undoLink = params.get('undo');
  useEffect(() => {
    if (variant !== 'fab' || !undoLink) return;
    let current = true;
    const load = () => void loadBatch(undoLink).then((batch) => {
      if (!current) return;
      if (batch.kind === 'unreachable') return setMessage('Couldn’t reach Penciled to undo that yet. Undo shows here once you’re back online.');
      const rest = new URLSearchParams(location.search);
      rest.delete('undo');
      const query = rest.toString();
      navigate(`${location.pathname}${query ? `?${query}` : ''}`, true);
      if (batch.kind === 'gone') return setMessage('That quick add can’t be undone anymore.');
      setColor(batch.result.color ?? '');
      setMessage('');
      setResult(batch.result);
    });
    load();
    const off = onBackOnline(load);
    return () => {
      current = false;
      off();
    };
  }, [variant, undoLink]);

  async function wait(sentence: string, sent?: { typedAt: Date; requestId: string }) {
    setPending('');
    setResult(null);
    setQueued(await enqueue(sentence, sent ? { typedAt: sent.typedAt, id: sent.requestId, sentAt: sent.typedAt } : {}));
  }

  async function unqueue() {
    if (!queued) return;
    const { id } = queued;
    setQueued(null);
    if ((await cancel(id)) === 'dropped') return;
    if (!isOnline()) setMessage('It’ll be taken back once you’re online.');
    outboxFlusher.run();
  }

  async function add(sentence: string) {
    if (!sentence.trim()) return;
    const onCalendar = path === '/';
    setError('');
    setResult(null);
    setQueued(null);
    // Close the sheet at once so you can move on; the + pencils a squiggle until the answer lands. A failure brings the sentence back.
    shut();
    setText('');
    setMessage('');
    if (!isOnline()) return wait(sentence.trim());
    const typedAt = new Date();
    const requestId = crypto.randomUUID();
    setPending(sentence.trim());
    announce('Penciling it in…');
    try {
      const r = await api<QuickAddResult>('/api/quick-add', { text: sentence, requestId });
      notifyDataChanged();
      const changed = r.items ?? [r];
      const added = changed.find((i) => i.action === 'add');
      if (onCalendar) {
        // The calendar jumps to the new item's day (another month too), and a pencil stroke flies out of the + into it.
        const view = new URLSearchParams(location.search).get('view') ?? 'month';
        const day = (added ?? changed[0]).date;
        if (new URLSearchParams(location.search).get('date') !== day) navigate(`/?view=${view}&date=${day}`);
        if (added) await landItem(added.id, addButton, () => setPending(''));
      }
      setPending('');
      // From the server, not the page: the item may be hidden in a full month cell. No color → the base yellow.
      setColor(r.color ?? '');
      setResult(r);
    } catch (e) {
      // The connection dropped on the way: it waits like any offline add.
      if (isNetworkError(e)) return wait(sentence.trim(), { typedAt, requestId });
      setPending('');
      setText(sentence);
      setError((e as Error).message);
      reopen();
    }
  }

  async function undo() {
    if (!result?.undo) return;
    const taken = result;
    setResult(null);
    // Undoing a done says nothing: the item turning back on the calendar is enough.
    setMessage((await undoBatch(supabase, taken, erase)).message);
    notifyDataChanged();
  }

  // The phone keyboard's callbacks stay the same function for the sheet's life, so typing never re-renders its keys.
  const mic = () => (listening ? voice.current?.stop() : listen());
  const latest = useRef({ add, mic });
  useLayoutEffect(() => {
    latest.current = { add, mic };
  });
  const typed = useCallback((t: string) => {
    setText(t);
    if (hasError.current) setError('');
  }, []);
  // The ×: wipes the sentence and puts the caret back at the start, keeping the field (and the phone's keys) up.
  const clear = () => {
    const el = input.current;
    if (el) {
      el.value = '';
      el.focus({ preventScroll: true });
      el.setSelectionRange(0, 0);
      // The notebook keyboard refreshes its suggestions and caps on the field's input event.
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    typed('');
  };
  const addTyped = useCallback((t: string) => void latest.current.add(t), []);
  const toggleMic = useCallback(() => latest.current.mic(), []);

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
        ? !hidden && <button type="button" ref={fab} className={`fab${open ? ' open' : ''}`} aria-label="Add" aria-busy={!!pending} onClick={reopen}>{pending ? <Squig size={30} /> : <Icon name="plus" size={26} />}</button>
        : (
          <button type="button" className={`add-anything${open ? ' open' : ''}`} aria-busy={!!pending} onClick={() => setOpen(true)}>
            <span className="plus">{pending ? <Squig size={20} /> : <Icon name="plus" size={18} />}</span>Add anything<kbd aria-hidden>N</kbd>
          </button>
        )}
      {open && (
        <Modal title="Add" className={`add-sheet${ownKeys ? ' own-keys' : ''}`} swipeToClose={false} onClose={closeSheet}>
          <form className={`add-form${error ? ' add-error' : listening ? ' voice' : focused ? ' pencil-line' : ''}`} onSubmit={(e: FormEvent) => (e.preventDefault(), void add(text))}>
            {/* A textarea so a long sentence wraps onto new lines (and the field grows) instead of scrolling out of sight; still one line of text: Enter adds, pasted newlines become spaces. */}
            <textarea
              ref={input}
              className="add-input"
              rows={1}
              inputMode={ownKeys ? 'none' : undefined}
              // Has its keyboard in the sheet; the app-wide one (phone-keyboard.tsx) leaves it alone.
              data-keys="own"
              aria-label="Quick add"
              placeholder={listening ? 'Listening…' : 'Lunch with Sam Fri at noon'}
              readOnly={listening}
              enterKeyHint="done"
              autoComplete="off"
              // Suggestions yes, but the system keyboard (laptop, iPad) never changes a word by itself.
              autoCorrect="off"
              value={text}
              onChange={(e) => typed(e.target.value.replace(/\r?\n/g, ' '))}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                void add(text);
              }}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
            />
            {/* Outside .in-field, which phones hide; pressing it never takes focus from the field. */}
            {text && !listening && (
              <button type="button" className="add-clear" aria-label="Clear" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={clear}>
                <Icon name="close" size={16} />
              </button>
            )}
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
          {/* The error comes with a freshly opened sheet, so it's an alert; the hint region stays mounted so changes are announced. */}
          {error && <p className="add-hint error" role="alert">{error}</p>}
          <div aria-live="polite">
            {error ? null : (
              <p className="add-hint">{listening ? 'Say it how you’d text it. Tap the mic when you’re done.' : 'Say it how you’d text it. Missing details come from similar past events.'}</p>
            )}
          </div>
          {ownKeys && (
            <SketchKeyboard input={input} onText={typed} action="add" onAction={addTyped} onMic={Speech && toggleMic} listening={listening} />
          )}
          <div className="add-manual">
            <Link to={`/events/new${dateQuery}`} className="btn"><Icon name="calendar" size={18} />Event</Link>
            <Link to={`/coursework/new${dateQuery}`} className="btn"><Icon name="check" size={18} />Coursework</Link>
          </div>
        </Modal>
      )}
      {queued && (
        <Toast onClose={() => setQueued(null)} undo={() => void unqueue()}>
          <span className="added">
            <span>Waiting to add “{queued.text}”<span className="muted"><br />It goes in once you’re back online.</span></span>
          </span>
        </Toast>
      )}
      {(result || message) && !queued && (
        // The check and the Undo button take the new item's color; the button runs out as the toast's time does.
        <Toast onClose={close} undo={result?.undo ? undo : undefined} color={result ? color || undefined : undefined}>
          {result ? (
            <span className={`added${long ? ' long' : ''}`}>
              <svg
                className={`added-check${color ? ' item-color' : ''}`}
                style={color ? ({ '--c': color } as CSSProperties) : undefined}
                width="28" height="28" viewBox="0 0 30 30" aria-hidden
              >
                <path className="blob" d="M15 2.5c7 0 12.5 4.6 12.5 12S22.3 27.5 15 27.5 2.5 22 2.5 15.2 8 2.5 15 2.5z" />
                <path className="mark" d="M9 15.5l4 4 8-9" />
              </svg>
              <span className="added-text">
                <button type="button" className={`link${items.length > 1 || long ? ' several' : ''}`} onClick={() => (navigate(items[0].url), close())}>{items.length === 1 && items[0].action === 'add' ? `Added ${result.summary}` : result.summary}</button>
                {details.length > 0 && (
                  <ul className="toast-details">
                    {details.map((line, i) => <li key={i}>{line}</li>)}
                  </ul>
                )}
                {assumptions.map((line, i) => <span key={i} className="toast-note muted">{line}</span>)}
                {shownFilled.length > 0 && <span className="toast-note muted">Filled in from past events: {shownFilled.join(', ')}</span>}
              </span>
            </span>
          ) : (
            <span>{message}</span>
          )}
        </Toast>
      )}
    </>
  );
}
