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
  const [tries, setTries] = useState(0);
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
    setTries((n) => n + 1);
    if (early) return;
    setBusy(true);
    setShown(false);
    const outcome = await enter(mode, email, password);
    setBusy(false);
    if ('notice' in outcome) setNotice(outcome.notice);
    if (!('problem' in outcome)) return;
    if (outcome.problem.mode) setMode(outcome.problem.mode);
    setProblem(outcome.problem);
  }

  function switchMode() {
    if (busy) return;
    setLeaving(mode);
    setMode(mode === 'in' ? 'up' : 'in');
    setProblem(null);
    setNotice('');
  }

  const fix = (at: 'email' | 'password') => () => setProblem((p) => (p?.at === at ? null : p));
  const wrong = (at: 'email' | 'password') => problem?.at === at ? { 'aria-invalid': true, 'aria-describedby': 'login-problem' } : {};
  const note = problem && (
    <p key={tries} id="login-problem" role="alert" className={`login-problem at-${problem.at}`}>
      {problem.at !== 'form' && <svg className="login-caret" width="14" height="12" viewBox="0 0 14 12" aria-hidden><path pathLength="100" d="M2 10.5C3.8 7.6 5.3 4.6 6.8 1.8c1.6 2.8 3.2 5.5 5.4 7.9" /></svg>}
      {problem.text}
    </p>
  );
  const squiggle = (at: 'email' | 'password') => problem?.at === at && (
    <svg key={tries} className="login-squiggle" width="90" height="9" viewBox="0 0 90 9" aria-hidden>
      <path pathLength="100" d="M2 5.8c3-2.6 7-4.2 11-1.6s8 3.2 13-.2 9-2.6 13 .4 7 2 11-.8 10-3 14 .2 8 2.8 12 .2 7-3.8 12-1.4" />
    </svg>
  );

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
            <div className="login-line">
              <input ref={emailField} id="login-email" type="email" name="email" autoComplete="email" spellCheck={false} required value={email} onChange={(e) => (setEmail(e.target.value), fix('email')())} {...wrong('email')} />
              {squiggle('email')}
            </div>
            {problem?.at === 'email' && note}
          </div>
          <div className="login-field">
            <label htmlFor="login-password">Password</label>
            <div className="login-line login-password">
              <input ref={passwordField} id="login-password" type={shown ? 'text' : 'password'} name="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={password} onChange={(e) => (setPassword(e.target.value), fix('password')())} {...wrong('password')} />
              <button type="button" className="login-show" aria-controls="login-password" aria-label={shown ? 'Hide what you typed' : 'Show what you typed'} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => setShown(!shown)}><Eye open={shown} /></button>
              {squiggle('password')}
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
          <button type="button" className="text-button" aria-disabled={busy} onClick={switchMode}>
            <Rolling leaving={leaving && OTHER[leaving]} k={mode}>{OTHER[mode]}</Rolling>
          </button>
        </p>
      </div>
    </main>
  );
}

function Eye({ open }: { open: boolean }) {
  return (
    <svg className={open ? 'login-eye open' : 'login-eye'} width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden>
      <path d="M3 12C6.5 18 16.5 18.5 21 12" />
      <path className="login-lid" d="M3 12C6.5 6 16.5 5.5 21 12" />
      <path className="login-lashes" d="M6.5 15.5L5.2 17.8M12.2 16.8L12.3 19.6M17.8 15.5L19.3 17.7" />
      <circle className="login-pupil" cx="12.2" cy="12" r="2.7" fill="currentColor" stroke="none" />
    </svg>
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

