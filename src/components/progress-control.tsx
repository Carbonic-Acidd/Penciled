import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { clampProgress, notchTurn, notchValue, progressLabel } from './progress-value';

/** How long after the last tap or drag the new value is saved, so a few quick taps make one write. */
export const PROGRESS_SAVE_DELAY = 450;

// Every progress write in flight, app-wide, one after another. The coursework form waits for these before it loads
// a row, so tapping Edit right after a tap never opens (and re-saves) the old value.
let queue: Promise<unknown> = Promise.resolve();

const shadedTo = (to: number) => (bar: { shadedFrom: number; shown: number }) => (bar.shown === to ? bar : { shadedFrom: bar.shown, shown: to });

/** Resolves once every progress write started so far has finished (whether it worked or not). */
export function progressSaved(): Promise<void> {
  return queue.then(() => undefined, () => undefined);
}

/**
 * A project's progress (0–100%), set right on its sheet. The bar changes at once; the value is saved a moment after
 * the last change (and at once if the sheet closes first). Writes go one at a time; a failed one puts back the last
 * value the server confirmed. `onError` hears about a failure after the sheet has closed.
 */
export function ProgressControl({ value, color, disabled, onSave, onError }: {
  value: number | null;
  color: string;
  disabled?: boolean;
  onSave: (progress: number) => Promise<void>;
  onError?: (message: string) => void;
}) {
  // `confirmed`: what the server has. `sent`: the last value handed to a write (or confirmed, when nothing is queued).
  const confirmed = useRef(clampProgress(value ?? 0));
  const sent = useRef(clampProgress(value ?? 0));
  const inFlight = useRef(0);
  const mounted = useRef(true);
  const [{ shadedFrom, shown }, setBar] = useState(() => ({ shadedFrom: clampProgress(value ?? 0), shown: clampProgress(value ?? 0) }));
  const [error, setError] = useState('');
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; to: number } | null>(null);
  const callbacks = useRef({ onSave, onError });
  useLayoutEffect(() => {
    callbacks.current = { onSave, onError };
  });

  // A new value from outside (a refetch) is taken unless a change of ours is waiting or still being written.
  useEffect(() => {
    if (pending.current || inFlight.current) return;
    confirmed.current = sent.current = clampProgress(value ?? 0);
    setBar(shadedTo(confirmed.current));
  }, [value]);

  const write = (to: number) => {
    pending.current = null;
    if (to === sent.current) return;
    sent.current = to;
    inFlight.current++;
    queue = queue.then(() => callbacks.current.onSave(to)).then(
      () => {
        confirmed.current = to;
      },
      (e: Error) => {
        console.error(e);
        const message = 'Couldn’t save that. Check your connection and try again.';
        sent.current = confirmed.current;
        if (!mounted.current) return callbacks.current.onError?.(`Couldn’t save the progress. ${e.message ?? ''}`.trim());
        if (pending.current) return; // a newer tap is waiting; it will be written next
        setBar(shadedTo(confirmed.current));
        setError(message);
      },
    ).finally(() => {
      inFlight.current--;
    });
  };

  // Closing the sheet right after a tap still saves it.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (pending.current) {
        clearTimeout(pending.current.timer);
        write(pending.current.to);
      }
    };
  }, []);

  const set = (n: number) => {
    const to = clampProgress(n);
    setBar(shadedTo(to));
    setError('');
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { to, timer: setTimeout(() => write(to), PROGRESS_SAVE_DELAY) };
  };

  const titleId = useId();
  const label = progressLabel(shown);
  return (
    <div className={`progress-ctl${shown === 100 ? ' full' : ''}`} style={{ '--c': color } as CSSProperties} data-progress={shown}>
      <div className="pc-head">
        <span className="pc-title" id={titleId}>Progress</span>
        <output className="pc-value" aria-live="polite">{label}</output>
      </div>
      <div className="pc-notches" role="group" aria-labelledby={titleId}>
        {Array.from({ length: 10 }, (_, i) => (
          <button
            key={i}
            type="button"
            className={`pc-notch${shown >= (i + 1) * 10 ? ' on' : shown > i * 10 ? ' part' : ''}`}
            style={{ '--turn': notchTurn(shadedFrom, shown, i) } as CSSProperties}
            aria-label={`${(i + 1) * 10}%`}
            aria-pressed={shown >= (i + 1) * 10}
            disabled={disabled}
            onClick={() => set(notchValue(shown, i))}
          />
        ))}
      </div>
      {error && <p className="error pc-error" role="alert">{error}</p>}
    </div>
  );
}
