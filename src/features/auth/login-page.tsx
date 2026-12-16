import { useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';
import { LogoMark } from '../../components/logo-mark';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'in' | 'up'>('in');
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

  function switchMode() {
    setMode(mode === 'in' ? 'up' : 'in');
    setError('');
    setNotice('');
  }

  return (
    <main className="login-wrap">
      <div className="login">
        <div className="login-brand">
          <h1 className="login-lockup">
            <LogoMark size={72} />
            <span className="display" translate="no">penciled</span>
          </h1>
          {/* The graphite line the pencil just drew, as in the logo */}
          <svg className="login-squiggle" viewBox="0 0 100 20" aria-hidden>
            <path d="M2 18C20 12 44 4 58 3C63 2.7 61 6 50 17C66 15.5 82 14.5 98 14" pathLength={100} />
          </svg>
        </div>
        <p className="tagline">Classes, coursework and everything else, on one calendar.</p>
        <form className="login-sheet" onSubmit={submit}>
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
        </form>
        <p className="switch muted">
          {mode === 'in' ? 'New here? ' : 'Have an account? '}
          <button type="button" className="text-button" onClick={switchMode}>
            {mode === 'in' ? 'Create an account' : 'Sign in'}
          </button>
        </p>
      </div>
    </main>
  );
}
