import { useCallback, useState, type FormEvent } from 'react';
import type { QuickAddResult } from '../../../shared/quick-add';
import { Toast } from '../../components/toast';
import { api } from '../../lib/api';
import { notifyDataChanged } from '../../lib/data-events';
import { navigate } from '../../lib/router';
import { supabase } from '../../lib/supabase';

type SpeechCtor = new () => { lang: string; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onend: () => void; start: () => void };
const Speech = (window as unknown as { SpeechRecognition?: SpeechCtor; webkitSpeechRecognition?: SpeechCtor }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: SpeechCtor }).webkitSpeechRecognition;

/** One sentence → one item, written immediately, with an Undo toast. */
export function QuickAddBar() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [result, setResult] = useState<QuickAddResult | null>(null);
  const [message, setMessage] = useState('');
  const close = useCallback(() => {
    setResult(null);
    setMessage('');
  }, []);

  async function add(sentence: string) {
    if (!sentence.trim()) return;
    setBusy(true);
    setMessage('');
    try {
      const r = await api<QuickAddResult>('/api/quick-add', { text: sentence });
      setResult(r);
      setText('');
      notifyDataChanged();
    } catch (e) {
      setMessage((e as Error).message);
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
      <form className="quick-add" onSubmit={(e: FormEvent) => (e.preventDefault(), void add(text))}>
        <input aria-label="Quick add" placeholder="Quick add: “Club meeting Wed 7pm for an hour in Curry”" value={text} onChange={(e) => setText(e.target.value)} disabled={busy} />
        {Speech && <button type="button" aria-label="Speak" disabled={busy || listening} onClick={listen}>{listening ? '…' : '🎤'}</button>}
        <button type="submit" disabled={busy || !text.trim()}>Add</button>
      </form>
      {(result || message) && (
        <Toast onClose={close}>
          {result ? (
            <span>
              <button type="button" className="link" onClick={() => (navigate(result.url), close())}>Added: {result.summary}</button>
              {result.filled.length > 0 && <span className="muted"> (filled from past events: {result.filled.join(', ')})</span>}{' '}
              <button type="button" onClick={undo}>Undo</button>
            </span>
          ) : (
            <span>{message}</span>
          )}
        </Toast>
      )}
    </>
  );
}
