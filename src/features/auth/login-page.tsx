import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { LogoMark } from '../../components/logo-mark';
import { enter, problemBefore, type Mode, type Problem } from './sign-in';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<Mode>('in');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  // The mode just left, while its words roll out of the button and the line under the card (cleared when that ends).
  const [leaving, setLeaving] = useState<Mode | null>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const field = problem?.at === 'email' ? emailField.current : problem?.at === 'password' ? passwordField.current : null;
    field?.focus();
    if (problem?.at === 'password') field?.select();
  }, [problem]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setLeaving(null); // the busy label replaces a roll still running
    setNotice('');
    const early = problemBefore(mode, email, !!emailField.current?.validity.valid, password);
    setProblem(early);
    if (early) return;
    setBusy(true);
    const outcome = await enter(mode, email, password);
    setBusy(false);
    if ('notice' in outcome) setNotice(outcome.notice);
    if (!('problem' in outcome)) return;
    if (outcome.problem.mode) setMode(outcome.problem.mode);
    setProblem(outcome.problem);
  }

  function switchMode() {
    setLeaving(mode);
    setMode(mode === 'in' ? 'up' : 'in');
    setProblem(null);
    setNotice('');
  }

  const fix = (at: 'email' | 'password') => () => setProblem((p) => (p?.at === at ? null : p));
  const wrong = (at: 'email' | 'password') => problem?.at === at ? { 'aria-invalid': true, 'aria-describedby': 'login-problem' } : {};
  const note = problem && <p id="login-problem" role="alert" className={`login-problem at-${problem.at}`}>{problem.text}</p>;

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
        <form className="login-sheet" noValidate onSubmit={submit}>
          <div className="login-field">
            <label htmlFor="login-email">Email</label>
            <input ref={emailField} id="login-email" type="email" name="email" autoComplete="email" spellCheck={false} required value={email} onChange={(e) => (setEmail(e.target.value), fix('email')())} {...wrong('email')} />
            {problem?.at === 'email' && note}
          </div>
          <div className="login-field">
            <label htmlFor="login-password">Password</label>
            <div className="login-password">
              <input ref={passwordField} id="login-password" type={shown ? 'text' : 'password'} name="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={password} onChange={(e) => (setPassword(e.target.value), fix('password')())} {...wrong('password')} />
              <button type="button" className="login-show" aria-controls="login-password" aria-label={shown ? 'Hide what you typed' : 'Show what you typed'} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>
            </div>
            {problem?.at === 'password' && note}
          </div>
          {problem?.at === 'form' && note}
          {notice && <p role="status" className="login-message">{notice}</p>}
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

