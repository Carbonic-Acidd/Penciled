import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { LogoMark } from '../../components/logo-mark';
import { Icon, type IconName } from '../../components/icon';
import { loginVariant, type LoginVariant } from './login-variant';

type Mode = 'in' | 'up';

// What Penciled does, for a first visit (the split layout).
const POINTS: [IconName, string, string][] = [
  ['sync', 'Canvas, already in', 'Due dates from your Canvas feed wait in the Inbox for a yes.'],
  ['book', 'Drop a syllabus', 'Every exam and deadline in it, read for you.'],
  ['mic', 'Say it, it’s on', '“Lunch with Sam Fri 3pm” goes straight onto the calendar.'],
];

// Each layout's card heading for the two modes (tabs and classic have none: the tabs, or the button, say it).
const HEADINGS: Partial<Record<LoginVariant, Record<Mode, string>>> = {
  split: { in: 'Sign in', up: 'Create your account' },
  notebook: { in: 'Welcome back', up: 'Start a new page' },
};

export function LoginPage() {
  const [variant] = useState(loginVariant);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<Mode>('in');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    const { data, error } =
      mode === 'in'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password });
    setBusy(false);
    if (error) setError(error.message);
    // With "Confirm email" on, sign-up returns no session until the link is clicked.
    else if (mode === 'up' && !data.session) setNotice('Check your email for a link to confirm your account, then sign in.');
  }

  function switchTo(next: Mode) {
    if (next === mode) return;
    setMode(next);
    setError('');
    setNotice('');
  }

  // Tabs: arrow keys move between the two (roving focus, as a tablist does).
  function tabKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const next: Mode = e.key === 'Home' ? 'in' : e.key === 'End' ? 'up' : mode === 'in' ? 'up' : 'in';
    switchTo(next);
    document.getElementById(`login-tab-${next}`)?.focus();
  }

  const heading = HEADINGS[variant]?.[mode];
  const tabs = variant === 'tabs';

  const fields = (
    <>
      <label>
        Email
        <input type="email" name="email" autoComplete="email" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        Password
        <input type="password" name="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error && <p role="alert" className="error login-message">{error}</p>}
      {notice && <p role="status" className="login-message">{notice}</p>}
      <button type="submit" className="btn primary" disabled={busy}>{busy ? (mode === 'in' ? 'Signing in…' : 'Creating account…') : mode === 'in' ? 'Sign in' : 'Create account'}
      </button>
    </>
  );

  return (
    <main className="login-wrap" data-login={variant}>
      <div className="login">
        <div className="login-intro">
          <div className="login-brand">
            <h1 className="login-lockup">
              <LogoMark size={variant === 'split' ? 88 : 80} drawSquiggle />
              <span className="display" translate="no">penciled</span>
            </h1>
          </div>
          <p className="tagline">Classes, coursework and everything else, on one calendar.</p>
        </div>
        <form className="login-sheet" onSubmit={submit}>
          {tabs && (
            <div className="seg full login-tabs" role="tablist" aria-label="Account">
              {(['in', 'up'] as const).map((m) => (
                <button
                  key={m} type="button" role="tab" id={`login-tab-${m}`} aria-controls="login-panel"
                  aria-selected={mode === m} tabIndex={mode === m ? 0 : -1}
                  onClick={() => switchTo(m)} onKeyDown={tabKey}
                >
                  {m === 'in' ? 'Sign in' : 'New account'}
                </button>
              ))}
            </div>
          )}
          {heading && <h2 key={mode} className="login-heading display"><span className="pencil-line">{heading}</span></h2>}
          {tabs ? <div id="login-panel" role="tabpanel" aria-labelledby={`login-tab-${mode}`}>{fields}</div> : fields}
        </form>
        {!tabs && (
          <p className="switch muted">
            {mode === 'in' ? 'New here? ' : 'Have an account? '}
            <button type="button" className="text-button" onClick={() => switchTo(mode === 'in' ? 'up' : 'in')}>
              {mode === 'in' ? 'Create an account' : 'Sign in'}
            </button>
          </p>
        )}
        {variant === 'split' && (
          <ul className="login-points">
            {POINTS.map(([icon, title, text]) => (
              <li key={title}>
                <span className="login-point-icon"><Icon name={icon} size={18} /></span>
                <span><strong>{title}</strong> {text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}
