import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { QuickAddResult } from '../../../shared/quick-add';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { Toast } from '../../components/toast';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { Link, navigate, usePath, useSearchParams } from '../../lib/router';
import { supabase } from '../../lib/supabase';

type SpeechCtor = new () => { lang: string; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onend: () => void; start: () => void };
const Speech = (window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: SpeechCtor }).webkitSpeechRecognition;

/**
 * The one way to add: a sheet with a sentence field (typed or spoken) and links to the manual forms.
 * "fab" is the phone's floating button; "sidebar" is the laptop's button, which also answers the N key.
 * One sentence → one item, written immediately, with an Undo toast.
 */
export function QuickAdd({ variant, hidden = false }: { variant: 'fab' | 'sidebar'; hidden?: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [result, setResult] = useState<QuickAddResult | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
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
    setBusy(true);
    setError('');
    close();
    try {
      const r = await api<QuickAddResult>('/api/quick-add', { text: sentence });
      setResult(r);
      setText('');
      setOpen(false);
      notifyDataChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    if (!result) return;
    const table = result.type === 'event' ? 'events' : 'coursework';
    const { error } = await supabase.from(table).delete().eq('id', result.id).eq('source', 'quick_add').eq('is_edited', false);
    setResult(null);
    setMessage(error ? error.message : 'Removed.');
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
          <form className="add-form" onSubmit={(e: FormEvent) => (e.preventDefault(), void add(text))}>
            <input
              className="add-input"
              aria-label="Quick add"
              placeholder="Lunch with Sam Fri at noon"
              autoFocus
              enterKeyHint="done"
              autoComplete="off"
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={busy}
            />
            <div className="in-field">
              {Speech && (
                <button type="button" className={`icon-button${listening ? ' listening' : ''}`} aria-label="Speak" disabled={busy || listening} onClick={listen}>
                  <Icon name="mic" />
                </button>
              )}
              <button type="submit" className="icon-button go" aria-label="Add" disabled={busy || !text.trim()}><Icon name="up" /></button>
            </div>
          </form>
          {error ? <p className="add-hint error" role="alert">{error}</p> : (
            <p className="add-hint">{busy ? 'Adding…' : 'Say it how you’d text it. Missing details come from similar past events.'}</p>
          )}
          <div className="add-manual">
            <Link to={`/events/new${dateQuery}`} className="btn" onClick={closeSheet}><Icon name="calendar" size={18} />Event</Link>
            <Link to={`/coursework/new${dateQuery}`} className="btn" onClick={closeSheet}><Icon name="check" size={18} />Coursework</Link>
          </div>
        </Modal>
      )}
      {(result || message) && (
        <Toast onClose={close}>
          {result ? (
            <span>
              <button type="button" className="link" onClick={() => (navigate(result.url), close())}>Added {result.summary}</button>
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
