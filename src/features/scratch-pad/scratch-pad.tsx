import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { OFFLINE_EDIT, useOnline } from '../../lib/online';
import { OWN_KEYS, useMediaQuery } from '../../lib/use-media-query';
import { useProfile } from '../../lib/use-profile';
import { saveNote } from './save-note';

/** One running note, opened from a quiet button (calendar header on phone, sidebar on laptop); saves itself as you type. */
export function ScratchPad({ variant }: { variant: 'icon' | 'side' }) {
  const profile = useProfile();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const typed = useRef('');
  const sent = useRef('');
  // Phones type on the app's notebook keyboard (src/app/phone-keyboard.tsx); set here too, since the pad opens focused.
  const ownKeys = useMediaQuery(OWN_KEYS);
  // Offline the note can be read (from the saved copy) but not changed: the change couldn't be saved.
  const offline = !useOnline();

  useEffect(() => () => clearTimeout(timer.current), []);

  function save(value: string) {
    sent.current = value;
    return saveNote(value, profile?.user_id ?? '');
  }

  function change(value: string) {
    typed.current = value;
    setText(value);
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      save(value).then(() => typed.current === value && setStatus('saved'), () => setStatus('error'));
    }, 600);
  }

  // Load the note when opening (not on every profile change), so typing is never overwritten by our own saves.
  function openPad() {
    const note = profile?.scratch_pad ?? '';
    typed.current = sent.current = note;
    setText(note);
    setStatus('saved');
    setOpen(true);
  }

  async function close() {
    clearTimeout(timer.current);
    // Mid-typing: flush the pending save rather than drop it (the sheet closes at once).
    if (status !== 'error' && typed.current !== sent.current) save(typed.current).catch(() => {});
    // An earlier save failed: try once more, and ask before losing the text if it still can't be saved.
    if (status === 'error') {
      setStatus('saving');
      try {
        await save(typed.current);
      } catch {
        setStatus('error');
        if (!confirm('Your note couldn’t be saved. Close it anyway and lose the changes? (Copy them first to keep them.)')) return;
      }
    }
    setOpen(false);
  }

  return (
    <>
      {variant === 'icon' ? (
        <button type="button" className="icon-button scratch-trigger" aria-label="Scratch pad" disabled={!profile} onClick={openPad}><Icon name="note" /></button>
      ) : (
        <button type="button" className="side-link" disabled={!profile} onClick={openPad}><Icon name="note" />Scratch pad</button>
      )}
      {open && (
        <Modal title="Scratch pad" onClose={close}>
          <textarea
            className="scratch"
            aria-label="Scratch pad"
            placeholder="Anything to remember…"
            autoFocus
            inputMode={ownKeys ? 'none' : undefined}
            // Start typing after the existing note, not before it.
            onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
            value={text}
            readOnly={offline}
            onChange={(e) => change(e.target.value)}
          />
          <p className="save-state" role="status">{status === 'saving' ? 'Saving…' : status === 'error' ? 'Not saved. Check your connection.' : offline ? OFFLINE_EDIT : 'Saved'}</p>
        </Modal>
      )}
    </>
  );
}
