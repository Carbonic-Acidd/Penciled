import { useState, type FormEvent } from 'react';
import { supabase } from '../../lib/supabase';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent, mode: 'in' | 'up') {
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

  return (
    <form className="login" onSubmit={(e) => submit(e, 'in')}>
      <h1>StayAhead</h1>
      <label>
        Email
        <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        Password
        <input type="password" autoComplete="current-password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="submit" disabled={busy}>Sign in</button>
      <button type="button" disabled={busy} onClick={(e) => submit(e, 'up')}>Create account</button>
    </form>
  );
}
