import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { notifyDataChanged } from '../lib/data-events';
import { allowLeave, canLeave, goBack, navigate } from '../lib/router';

export function useFormError() {
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLParagraphElement>(null);
  function fail(message: string, alsoSet?: () => void) {
    flushSync(() => (setError(message), alsoSet?.()));
    errorRef.current?.focus({ preventScroll: true });
    errorRef.current?.scrollIntoView({ block: 'center' });
  }
  return { error, setError, errorRef, fail };
}

export function useFinish<State>(state: State) {
  const [note, setNote] = useState('');
  const open = useRef(false);
  const latest = useRef(state);
  useLayoutEffect(() => {
    latest.current = state;
  }, [state]);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  const finish = (to: string, saved?: State) => {
    notifyDataChanged();
    if (!open.current) return;
    if (saved && latest.current !== saved) return setNote('Saved, except what you changed since. Save again to keep that too.');
    allowLeave();
    navigate(to);
  };
  return { finish, note };
}

export function FormBar({ title, busy, note, leaveFreely }: { title: string; busy: boolean; note: string; leaveFreely?: boolean }) {
  return (
    <div className="form-bar">
      <button type="button" className="text-button" onClick={() => (leaveFreely ? (allowLeave(), true) : canLeave()) && goBack()}>Cancel</button>
      <h1 className="display">{title}</h1>
      <button type="submit" className="btn primary small" disabled={busy}>Save</button>
      {note && <p className="form-note" role="alert">{note}</p>}
    </div>
  );
}
