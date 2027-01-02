import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { QUICK_ADD_UNDO_MS, quickAddResultSchema, type QuickAddResult } from '../../../shared/quick-add';
import { EVERY_WEEK, undoBatch, undoByDay, undoChanges, type Erase, type Undone } from '../../../shared/quick-add-undo';
import { weekdayOf } from '../../../shared/time';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { openSystemKeyboard, SketchKeyboard } from '../../components/sketch-keyboard/sketch-keyboard';
import { Squig } from '../../components/squig';
import { TOAST_MS, Toast, UNDO_FAILED, announce } from '../../components/toast';
import { onAddFrom, type AddFrom } from '../../lib/add-from';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { isNetworkError, isOnline, onBackOnline } from '../../lib/online';
import { compose, dequeue, enqueue, flushOutbox, isMine, sendNow, takeBack, useHandedBack, useOutbox, type Queued } from '../../lib/outbox';
import { eraseItem } from '../../lib/erase';
import { WEEKDAY_NAMES, formatDate } from '../../lib/format';
import { landItem } from '../../lib/land';
import { Link, navigate, usePath, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';
import { OWN_KEYS, WIDE, useMediaQuery } from '../../lib/use-media-query';
import { trackVisualViewport } from '../../lib/visual-viewport';
import { isClosing, morphClose, morphOpen } from './fab-morph';
import { usePhotoAdd } from './photo-add';
import { VoiceLine } from './voice-line';

type Failed = { id: string; text: string; error: string; typedAt?: string };
const HANDED_BACK = 'penciled:add-handed-back';
const whyNot = (q: Queued) => `Couldn’t add “${q.text}”${q.refused ? '' : ' yet'}: ${q.error}`;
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

const SEND_GAVE_UP_MS = 120_000;
const SHORT = 60;

async function undoSent(q: Queued): Promise<undefined> {
  const requests = () => supabase.from('quick_add_requests');
  const { error } = await requests().insert({ user_id: q.owner, id: q.id });
  if (!error) return;
  if (error.code !== '23505') throw error;
  const { data } = await requests().select('result, created_at').eq('id', q.id).maybeSingle().throwOnError();
  if (!data?.result) {
    if (data && Date.now() - Date.parse(data.created_at) > SEND_GAVE_UP_MS) return;
    throw new Error('Still adding that one.');
  }
  const failed = await undoChanges(supabase, (data.result as unknown as QuickAddResult).undo);
  if (failed) throw failed;
  notifyDataChanged();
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

const fullDay = (date: string) => date === EVERY_WEEK ? 'the weekly ones' : formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' });

const erase: Erase = async (ids) => {
  const restores = await Promise.all(ids.map((id) => eraseItem(id)));
  return () => restores.forEach((restore) => restore());
};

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
  const [undoneDays, setUndoneDays] = useState<{ of: QuickAddResult; dates: string[] } | null>(null);
  const picking = !!result && undoneDays?.of === result ? undoneDays.dates : null;
  const days = picking && result ? undoByDay(result.undo) : [];
  const [failedUndo, setFailedUndo] = useState<QuickAddResult | null>(null);
  const undoNote = result && failedUndo === result ? UNDO_FAILED : '';
  const undoing = useRef<Promise<unknown>>(Promise.resolve());
  const notUndone = useRef<{ of: QuickAddResult; left: QuickAddResult } | null>(null);
  const daysLeft = days.filter((d) => !picking?.includes(d.date));
  const [error, setError] = useState('');
  // A sentence typed offline, waiting on the device to be sent: its toast says so, and its Undo takes it back.
  const [queuedAdd, setQueued] = useState<Queued | null>(null);
  // Only while it's still waiting: once sent (by whichever add sheet sends, the phone's + on a laptop too) it leaves.
  const outbox = useOutbox();
  const queued = queuedAdd && outbox.some((q) => q.id === queuedAdd.id) ? queuedAdd : null;
  const failed = useRef<Failed | null>(null);
  const failedOutside = useRef<Failed | null>(null);
  const [overPad, setOverPad] = useState(false);
  const [aside, setAside] = useState<Failed[]>([]);
  const handedBack = useHandedBack();
  const [noticeId, setNoticeId] = useState('');
  const notice = handedBack.find((q) => q.id === noticeId);
  const isOnScreen = useMediaQuery(WIDE) === (variant === 'sidebar');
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
  const [systemKeys, setSystemKeys] = useState(false);
  const ownKeys = useMediaQuery(OWN_KEYS) && !systemKeys;
  // Phone: the sheet's × carries it back down and lands as the + before the sheet goes (fab-morph.ts).
  const shut = useCallback(() => {
    const gone = () => {
      setOpen(false);
      setSystemKeys(false);
    };
    if (!fab.current) return gone();
    morphClose(fab.current.getBoundingClientRect()).then(gone, () => {});
  }, []);
  // A failed add brings the sheet back; if it is still on its way down, it turns around from where it is.
  const reopen = () => {
    if (fab.current && isClosing()) {
      morphOpen(fab.current.getBoundingClientRect());
      latest.current.startOver();
    }
    setOpen(true);
  };
  const photo = usePhotoAdd(open, { onStart: () => voice.current?.cancel(), onAdded: shut });
  const { abandon, dismiss } = photo;
  const closeSheet = useCallback(() => {
    voice.current?.cancel();
    abandon();
    shut();
    setError('');
  }, [shut, abandon]);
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
    if (!el?.offsetWidth) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
    el.style.overflowY = el.scrollHeight > el.clientHeight + 1 ? 'auto' : '';
  }, []);
  useLayoutEffect(fitInput, [text, open, photo.active, fitInput]);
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
      if (e.key.toLowerCase() !== 'n' || e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, select, [contenteditable]') || document.querySelector('[role=dialog]')) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [variant]);

  useEffect(() => {
    if (!isOnScreen) return;
    const tell = (e: Event) => setNoticeId((e as CustomEvent<string>).detail);
    window.addEventListener(HANDED_BACK, tell);
    return () => window.removeEventListener(HANDED_BACK, tell);
  }, [isOnScreen]);

  // Offline adds wait on the device and are sent in order once there's a connection: when the app starts, comes back
  // online or into view (iOS has no Background Sync). The phone's + is always mounted, so it does the sending.
  const flush = useCallback(() => void flushOutbox(
    (q) => (q.undone ? undoSent(q) : api<QuickAddResult>('/api/quick-add', { text: q.text, typedAt: q.typedAt, requestId: q.id }, q.owner)),
    (_q, r) => {
      notifyDataChanged();
      setOverPad(!!document.querySelector('.modal .scratch'));
      setColor(r?.color ?? '');
      setResult(r ?? null);
    },
    (q) => window.dispatchEvent(new CustomEvent(HANDED_BACK, { detail: q.id })),
    (q) => window.dispatchEvent(new CustomEvent(HANDED_BACK, { detail: q.id })),
  ), []);
  useEffect(() => {
    if (variant !== 'fab') return;
    if (isOnline()) flush();
    const onVisible = () => document.visibilityState === 'visible' && isOnline() && flush();
    document.addEventListener('visibilitychange', onVisible);
    const off = onBackOnline(flush);
    return () => (off(), document.removeEventListener('visibilitychange', onVisible));
  }, [variant, flush]);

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

  async function wait(q: Queued) {
    setResult(null);
    setQueued(await enqueue(q));
  }

  function unqueue() {
    if (queued) void takeBack(queued.id).then(() => isOnline() && flush());
    setQueued(null);
  }

  async function add(sentence: string, outside?: AddFrom) {
    const said = sentence.trim();
    if (!said) return;
    voice.current?.cancel();
    const lastFailed = (outside ? failedOutside : failed).current;
    const again = lastFailed?.text === said ? lastFailed : null;
    const typedAt = again?.typedAt;
    const q = compose(said, typedAt ? new Date(typedAt) : new Date(), again?.id);
    let settled = false;
    const settle = (added: boolean) => {
      if (settled) return;
      settled = true;
      if (outside) outside.settled(added);
      else setPending('');
    };
    setOverPad(!!outside);
    const onCalendar = path === '/';
    setResult(null);
    setQueued(null);
    // Close the sheet at once so you can move on; the + pencils a squiggle until the answer lands. A failure brings the sentence back.
    if (outside) failedOutside.current = null;
    else {
      const next = latest.current.aside[0];
      setAside((list) => list.slice(1));
      if (!next) shut();
      putBack(next ?? null);
    }
    setMessage('');
    if (!isOnline()) {
      settle(true);
      return wait(q);
    }
    if (!outside) setPending(q.text);
    announce('Penciling it in…');
    try {
      const r = await sendNow(q, () => api<QuickAddResult>('/api/quick-add', { text: q.text, typedAt, requestId: q.id }, q.owner));
      if (!isMine(q)) return;
      notifyDataChanged();
      const changed = r.items ?? [r];
      const added = changed.find((i) => i.action === 'add');
      if (onCalendar && location.pathname === '/') {
        // The calendar jumps to the new item's day (another month too), and a pencil stroke flies out of the + into it.
        const view = new URLSearchParams(location.search).get('view') ?? 'month';
        const day = (added ?? changed[0]).date;
        if (new URLSearchParams(location.search).get('date') !== day) navigate(`/?view=${view}&date=${day}`);
        if (added) await landItem(added.id, () => outside?.from() ?? addButton(), () => settle(true));
      }
      settle(true);
      // From the server, not the page: the item may be hidden in a full month cell. No color → the base yellow.
      setColor(r.color ?? '');
      setResult(r);
    } catch (e) {
      // The connection dropped on the way: it waits like any offline add.
      const waits = isNetworkError(e) || !isMine(q);
      settle(waits);
      if (waits) return wait(q);
      const failure = { id: q.id, text: q.text, error: (e as Error).message, typedAt };
      if (outside) {
        failedOutside.current = failure;
        return setMessage(`Couldn’t add “${q.text.length > SHORT ? `${q.text.slice(0, SHORT).trimEnd()}…` : q.text}”: ${failure.error}`);
      }
      if (latest.current.typing) setAside((list) => [...list, failure]);
      else putBack(failure);
      reopen();
    }
  }

  function putBack(f: Failed | null) {
    failed.current = f;
    setText(f?.text ?? '');
    setError(f?.error ?? '');
  }

  function undoInTurn(from: QuickAddResult, day?: string): Promise<Undone> {
    const run = undoing.current.then(async () => {
      const undone = await undoBatch(supabase, notUndone.current?.of === from ? notUndone.current.left : from, erase, day);
      if (undone.left) notUndone.current = { of: from, left: undone.left };
      return undone;
    });
    undoing.current = run.catch(() => {});
    return run;
  }

  async function undoAll() {
    if (!result?.undo) return;
    setResult(null);
    setMessage('');
    setFailedUndo(null);
    // Undoing a done says nothing: the item turning back on the calendar is enough.
    const undone = await undoInTurn(result);
    if (undone.failed) {
      setFailedUndo(result);
      setResult((now) => now ?? result);
    } else setMessage(undone.message);
    notifyDataChanged();
  }

  function undo() {
    if (result && !picking && undoByDay(result.undo).length > 1) setUndoneDays({ of: result, dates: [] });
    else void undoAll();
  }

  async function undoDay(date: string) {
    if (!result || !picking || picking.includes(date)) return;
    if (daysLeft.length === 1) return undoAll();
    setFailedUndo(null);
    setUndoneDays({ of: result, dates: [...picking, date] });
    const { message, left } = await undoInTurn(result, date);
    if (left) announce(`Undone: ${fullDay(date)}`);
    else setUndoneDays((now) => (now?.of === result ? { of: result, dates: now.dates.filter((d) => d !== date) } : now));
    setMessage(message);
    notifyDataChanged();
  }

  // The phone keyboard's callbacks stay the same function for the sheet's life, so typing never re-renders its keys.
  const mic = () => (listening ? voice.current?.stop() : listen());
  const typing = listening || !!text.trim();
  const { startOver } = photo;
  const latest = useRef({ add, mic, typing, aside, startOver });
  useLayoutEffect(() => {
    latest.current = { add, mic, typing, aside, startOver };
  });
  useEffect(() => (isOnScreen ? onAddFrom((from) => void latest.current.add(from.text, from)) : undefined), [isOnScreen]);
  const typed = useCallback((t: string) => {
    setText(t);
    if (t.trim() !== failed.current?.text) failed.current = null;
    if (hasError.current) setError('');
    dismiss();
  }, [dismiss]);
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
  const toSystemKeyboard = useCallback(() => {
    if (!input.current) return;
    setSystemKeys(true);
    openSystemKeyboard(input.current, { preventScroll: true });
  }, []);

  // Words show in the field as they are heard; the sentence is added when speech ends (a pause, or the mic tapped again).
  function listen() {
    if (!Speech) return;
    const rec = new Speech();
    rec.lang = 'en-US';
    rec.interimResults = true;
    const isRejected = !!failed.current?.error && failed.current.text === text.trim();
    const typedBefore = isRejected ? '' : text.trim();
    let said = '';
    let done = false;
    const send = () => {
      if (done) return;
      done = true;
      voice.current = null;
      if (said) void add(said);
    };
    rec.onresult = (e) => {
      const heard = Array.from({ length: e.results.length }, (_, i) => e.results[i][0].transcript).join('').trim();
      if (done || !heard) return;
      said = typedBefore ? `${typedBefore} ${heard}` : heard;
      heardAt.current = performance.now();
      if (said !== failed.current?.text) failed.current = null;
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
    setError('');
    dismiss();
    setListening(true);
    rec.start();
  }

  function bringBack(f: Failed) {
    voice.current?.cancel();
    const now = { id: failed.current?.id ?? crypto.randomUUID(), text: text.trim(), error, typedAt: failed.current?.typedAt };
    const kept = now.text ? [now] : [];
    setAside(aside.includes(f) ? aside.flatMap((x) => (x === f ? kept : [x])) : [...kept, ...aside]);
    putBack(f);
    input.current?.focus({ preventScroll: true });
  }

  function takeOut(q: Queued) {
    void dequeue(q.id);
    bringBack({ id: q.id, text: q.text, error: q.refused ? (q.error ?? '') : '', typedAt: q.typedAt });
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
        <Modal title="Add" className={`add-sheet${ownKeys ? ' own-keys' : ''}${photo.active ? ' photo-mode' : ''}`} swipeToClose={false} onClose={closeSheet}>
          <form className={`add-form${error ? ' add-error' : listening ? ' voice' : focused ? ' pencil-line' : ''}`} onSubmit={(e: FormEvent) => (e.preventDefault(), void add(text))} onPaste={photo.paste}>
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
          {handedBack.map((q) => (
            <p key={q.id} className="add-hint error" role="alert">
              {whyNot(q)}{' '}
              <button type="button" className="text-button" onClick={() => takeOut(q)}>Bring it back</button>
            </p>
          ))}
          {aside.map((f) => (
            <p key={f.id} className="add-hint error" role="alert">
              {f.error ? `Couldn’t add “${f.text}”: ${f.error}` : `Not added yet: “${f.text}”`}{' '}
              <button type="button" className="text-button" onClick={() => bringBack(f)}>Bring it back</button>
            </p>
          ))}
          <div aria-live="polite">
            {error ? null : (
              <p className="add-hint">{listening ? 'Say it how you’d text it. Tap the mic when you’re done.' : 'Say it how you’d text it. Missing details come from similar past events.'}</p>
            )}
          </div>
          {ownKeys && (
            <SketchKeyboard input={input} onText={typed} action="add" onAction={addTyped} onMic={Speech && toggleMic} onSystemKeyboard={toSystemKeyboard} listening={listening} />
          )}
          <div className="add-manual">
            <Link to={`/events/new${dateQuery}`} className="btn"><Icon name="calendar" size={18} />Event</Link>
            <Link to={`/coursework/new${dateQuery}`} className="btn"><Icon name="check" size={18} />Coursework</Link>
            {photo.button}
          </div>
          {photo.panel}
        </Modal>
      )}
      {photo.toast}
      {queued && (
        <Toast overPad={overPad} onClose={() => setQueued(null)} undo={unqueue}>
          <span className="added">
            <span>Waiting to add “{queued.text}”<span className="muted"><br />It goes in once you’re back online.</span></span>
          </span>
        </Toast>
      )}
      {notice && (
        <Toast lane="handed-back" onClose={() => setNoticeId('')} action={{ label: 'Bring it back', onClick: () => (takeOut(notice), reopen()) }}>
          <span className="added-text">
            {whyNot(notice)}
            {handedBack.length > 1 && <span className="toast-note muted">{handedBack.length - 1} more waiting in Add</span>}
          </span>
        </Toast>
      )}
      {(result || message) && !queued && (
        // The check and the Undo button take the new item's color; the button runs out as the toast's time does.
        <Toast
          overPad={overPad}
          onClose={close}
          undo={result?.undo ? undo : undefined}
          undoLabel={picking ? 'Undo all' : undefined}
          undoKey={result?.undo ? () => void undoAll() : undefined}
          color={result ? color || undefined : undefined}
          ms={picking ? TOAST_MS * 2 : undefined}
        >
          {picking ? (
            <span className="added-text">
              <span className="undo-ask">Undo which day?</span>
              <span className="sr-only">{days.map((d) => `${fullDay(d.date)}, `).join('')}or all of them.</span>
              <span className="undo-days">
                {days.map((d) => (
                  <button
                    key={d.date}
                    type="button"
                    className="undo-day"
                    aria-label={`Undo ${fullDay(d.date)}`}
                    aria-disabled={picking.includes(d.date)}
                    onClick={() => void undoDay(d.date)}
                  >
                    {d.date === EVERY_WEEK ? 'Weekly' : `${WEEKDAY_NAMES[weekdayOf(d.date)]} ${Number(d.date.slice(8))}`}
                  </button>
                ))}
              </span>
              {(undoNote || message) && <span className="toast-note muted">{undoNote || message}</span>}
            </span>
          ) : result ? (
            <span className="added">
              <svg
                className={`added-check${color ? ' item-color' : ''}`}
                style={color ? ({ '--c': color } as CSSProperties) : undefined}
                width="28" height="28" viewBox="0 0 30 30" aria-hidden
              >
                <path className="blob" d="M15 2.5c7 0 12.5 4.6 12.5 12S22.3 27.5 15 27.5 2.5 22 2.5 15.2 8 2.5 15 2.5z" />
                <path className="mark" d="M9 15.5l4 4 8-9" />
              </svg>
              <span className="added-text">
                <button type="button" className={`link${items.length > 1 ? ' several' : ''}`} onClick={() => (navigate(items[0].url), close())}>{items.length === 1 && items[0].action === 'add' ? `Added ${result.summary}` : result.summary}</button>
                {result.skipped?.map((line, i) => <span key={i} className="toast-note muted">{line}</span>)}
                {shownFilled.length > 0 && <span className="toast-note muted">Filled in from past events: {shownFilled.join(', ')}</span>}
                {undoNote && <span className="toast-note">{undoNote}</span>}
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
