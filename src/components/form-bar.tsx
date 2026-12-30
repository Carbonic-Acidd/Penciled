import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { notifyDataChanged } from '../lib/data-events';
import { allowLeave, canLeave, goBack, Link, navigate } from '../lib/router';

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

export function useFinish() {
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  return (to: string) => {
    notifyDataChanged();
    if (!open.current) return;
    allowLeave();
    navigate(to);
  };
}

const NO_SUCH_ROW = 'PGRST116';
const NOT_AN_ID = '22P02';

export const cantOpen = (what: string, code: string | undefined) => (code === NO_SUCH_ROW || code === NOT_AN_ID
  ? `This ${what} doesn’t exist anymore.`
  : `Couldn’t open this ${what}. Check your connection and try again.`);

export function FormCantOpen({ message }: { message: string }) {
  return <div className="page empty"><strong>{message}</strong><Link to="/">Back to the calendar</Link></div>;
}

export function FormBar({ title, busy, leaveFreely }: { title: string; busy: boolean; leaveFreely?: boolean }) {
  return (
    <div className="form-bar">
      <button type="button" className="text-button" onClick={() => (leaveFreely ? (allowLeave(), true) : canLeave()) && goBack()}>Cancel</button>
      <h1 className="display">{title}</h1>
      <button type="submit" className="btn primary small" disabled={busy}>Save</button>
    </div>
  );
}
