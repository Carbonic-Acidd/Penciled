import { useState, type FormEvent } from 'react';
import { MIN_PASSWORD } from '../../../shared/auth';
import { isNetworkError } from '../../lib/online';
import { enter } from '../../lib/session';
import { LogoMark } from '../../components/logo-mark';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<Mode>('in');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The mode just left, while its words roll out of the button and the line under the card (cleared when that ends).
  const [leaving, setLeaving] = useState<Mode | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLeaving(null); // the busy label replaces a roll still running
    setBusy(true);
    setError('');
    try {
      await enter(mode === 'in' ? 'sign-in' : 'sign-up', email, password);
    } catch (err) {
      setError(isNetworkError(err) ? 'Couldn’t reach Penciled. Check your connection and try again.' : (err as Error).message);
    }
    setBusy(false);
  }

  function switchMode() {
    setLeaving(mode);
    setMode(mode === 'in' ? 'up' : 'in');
    setError('');
  }

  return (
    <main className="login-wrap">
      <div className="login">
        <div className="login-brand">
          <h1 className="login-lockup">
            <LogoMark size={80} drawSquiggle />
            <span className="display" translate="no">penciled</span>
          </h1>
        </div>
        <p className="tagline">Classes, coursework and everything else, on one calendar.</p>
        <form className="login-sheet" onSubmit={submit}>
          <label>
            Email
            <input type="email" name="email" autoComplete="email" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label>
            Password
            <input type="password" name="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required minLength={mode === 'up' ? MIN_PASSWORD : undefined} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <p role="alert" className="error login-message">{error}</p>}
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? (mode === 'in' ? 'Signing in…' : 'Creating account…') : (
              <Rolling leaving={leaving && SUBMIT[leaving]} onDone={() => setLeaving(null)} k={mode}>{SUBMIT[mode]}</Rolling>
            )}
          </button>
        </form>
        <p className="switch muted">
          <Rolling leaving={leaving && ASK[leaving]} k={mode}>{ASK[mode]}</Rolling>{' '}
          {/* The button itself stays put, so it keeps focus; only its words roll. */}
          <button type="button" className="text-button" onClick={switchMode}>
            <Rolling leaving={leaving && OTHER[leaving]} k={mode}>{OTHER[mode]}</Rolling>
          </button>
        </p>
      </div>
    </main>
  );
}

type Mode = 'in' | 'up';
const SUBMIT: Record<Mode, string> = { in: 'Sign in', up: 'Create account' };
const ASK: Record<Mode, string> = { in: 'New here?', up: 'Have an account?' };
const OTHER: Record<Mode, string> = { in: 'Create an account', up: 'Sign in' };

/**
 * Words that change by rolling: the old words slide up and fade out while the new ones rise into their place (styles.css,
 * "login"). The old copy is aria-hidden, so a button's name is only ever the new words. Keyed by mode so each switch
 * replays, even mid-roll; onDone fires when the new words have landed.
 */
function Rolling({ children, leaving, k, onDone }: { children: string; leaving: string | null; k: string; onDone?: () => void }) {
  return (
    <span className={leaving ? 'roll rolling' : 'roll'}>
      {leaving && <span key={`out-${k}`} className="roll-out" aria-hidden>{leaving}</span>}
      <span key={`in-${k}`} className="roll-in" onAnimationEnd={onDone}>{children}</span>
    </span>
  );
}

