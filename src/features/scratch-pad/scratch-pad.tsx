import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { Toast } from '../../components/toast';
import { OFFLINE_EDIT, useOnline } from '../../lib/online';
import { OWN_KEYS, useMediaQuery } from '../../lib/use-media-query';
import { useProfile } from '../../lib/use-profile';
import { saveNote, useUnsavedNote } from './save-note';

/** One running note, opened from a quiet button (calendar header on phone, sidebar on laptop); saves itself as you type. */
export function ScratchPad({ variant }: { variant: 'icon' | 'side' }) {
  const profile = useProfile();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const owner = useRef('');
  const unsaved = useUnsavedNote(profile?.user_id ?? '');
  const [told, setTold] = useState<typeof unsaved>();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const typed = useRef('');
  const sent = useRef('');
  // Phones type on the app's notebook keyboard (src/app/phone-keyboard.tsx); set here too, since the pad opens focused.
  const ownKeys = useMediaQuery(OWN_KEYS);
  // Offline the note can be read (from the saved copy) but not changed: the change couldn't be saved.
  const offline = !useOnline();

  useEffect(() => () => {
    clearTimeout(timer.current);
    if (typed.current !== sent.current) saveNote(typed.current, owner.current).catch(() => {});
  }, []);

  function save(value: string) {
    sent.current = value;
    return saveNote(value, owner.current);
  }

  function change(value: string) {
    typed.current = value;
    setText(value);
    setSaving(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      save(value).catch(() => {}).then(() => typed.current === value && setSaving(false));
    }, 600);
  }

  // Load the note when opening (not on every profile change), so typing is never overwritten by our own saves.
  function openPad() {
    const note = unsaved?.text ?? profile?.scratch_pad ?? '';
    owner.current = profile?.user_id ?? '';
    setTold(unsaved);
    typed.current = sent.current = note;
    setText(note);
    setSaving(false);
    setOpen(true);
  }

  function close() {
    clearTimeout(timer.current);
    // Mid-typing: flush the pending save rather than drop it (the sheet closes at once).
    if (typed.current !== sent.current || unsaved) save(typed.current).catch(() => {});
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
          <p className="save-state" role="status">{saving ? 'Saving…' : unsaved ? 'Not saved. Check your connection.' : offline ? OFFLINE_EDIT : 'Saved'}</p>
        </Modal>
      )}
      {variant === 'side' && unsaved && unsaved !== told && !open && (
        <Toast onClose={() => setTold(unsaved)} action={{ label: 'Open', onClick: openPad }}>
          <span>Your note couldn’t be saved. Open it to try again.</span>
        </Toast>
      )}
    </>
  );
}
