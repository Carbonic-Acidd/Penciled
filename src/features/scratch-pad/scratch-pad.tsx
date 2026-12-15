import { useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/modal';
import { updateProfile, useProfile } from '../../lib/use-profile';

/** One running note, opened from a subtle corner button; saves itself as you type. */
export function ScratchPad() {
  const profile = useProfile();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  function change(value: string) {
    setText(value);
    setStatus('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      updateProfile({ scratch_pad: value }).then(() => setStatus('saved'), () => setStatus('error'));
    }, 600);
  }

  // Load the note when opening (not on every profile change), so typing is never overwritten by our own saves.
  function openPad() {
    setText(profile?.scratch_pad ?? '');
    setStatus('saved');
    setOpen(true);
  }

  function close() {
    // Flush a pending save rather than drop it.
    if (status === 'saving') {
      clearTimeout(timer.current);
      void updateProfile({ scratch_pad: text });
    }
    setOpen(false);
  }

  return (
    <>
      <button type="button" className="scratch-button" aria-label="Scratch pad" disabled={!profile} onClick={openPad}>✎</button>
      {open && (
        <Modal title="Scratch pad" onClose={close}>
          <textarea className="scratch" rows={10} autoFocus value={text} onChange={(e) => change(e.target.value)} />
          <p className="muted">{status === 'saving' ? 'Saving…' : status === 'error' ? 'Not saved. Check your connection.' : 'Saved'}</p>
        </Modal>
      )}
    </>
  );
}
