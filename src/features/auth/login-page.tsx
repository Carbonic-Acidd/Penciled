import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { LogoMark } from '../../components/logo-mark';
import { client } from '../../lib/client';
import { ASK, BUSY, OTHER, SUBMIT, type Mode } from './login-words';

export function LoginPage() {
  const form = useRef<HTMLFormElement>(null);
  const [mode, setMode] = useState<Mode>('in');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  // The mode just left, while its words roll out of the button and the line under the card (cleared when that ends).
  const [leaving, setLeaving] = useState<Mode | null>(null);

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void send(e.currentTarget, mode);
  }

  async function send(from: HTMLFormElement, mode: Mode) {
    const typed = new FormData(from);
    const credentials = { email: String(typed.get('email')), password: String(typed.get('password')) };
    setLeaving(null); // the busy label replaces a roll still running
    setBusy(true);
    setError('');
    setNotice('');
    const loaded = client.now() ?? await client.load().catch(() => null);
    if (!loaded) {
      setBusy(false);
      return setError('Couldn’t reach Penciled. Check your connection, reload and try again.');
    }
    const { auth } = loaded.supabase;
    const { data, error } = await (mode === 'in' ? auth.signInWithPassword(credentials) : auth.signUp(credentials));
    setBusy(false);
    if (error) setError(error.message);
    // With "Confirm email" on, sign-up returns no session until the link is clicked.
    else if (mode === 'up' && !data.session) setNotice('Check your email for a link to confirm your account, then sign in.');
  }

  useLayoutEffect(() => {
    const root = document.getElementById('root')!;
    const { sent, mode: tapped } = root.dataset;
    root.onsubmit = root.onclick = null;
    delete root.dataset.sent;
    delete root.dataset.mode;
    const early: Mode = tapped === 'up' ? 'up' : 'in';
    setMode(early);
    if (sent !== undefined) void send(form.current!, early);
  }, []);

  function switchMode() {
    setLeaving(mode);
    setMode(mode === 'in' ? 'up' : 'in');
    setError('');
    setNotice('');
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
        <form ref={form} className="login-sheet" onSubmit={submit}>
          <label>
            Email
            <input type="email" name="email" autoComplete="email" spellCheck={false} required />
          </label>
          <label>
            Password
            <input type="password" name="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required minLength={6} />
          </label>
          {error && <p role="alert" className="error login-message">{error}</p>}
          {notice && <p role="status" className="login-message">{notice}</p>}
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? BUSY[mode] : (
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

