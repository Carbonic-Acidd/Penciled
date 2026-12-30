import { isOnline } from '../../lib/online';
import { supabase } from '../../lib/supabase';

export type Mode = 'in' | 'up';
export type Problem = { at: 'email' | 'password' | 'form'; text: string; mode?: Mode };
export type Outcome = { problem: Problem } | { notice: string } | { signedIn: true };
type AuthFailure = { code?: string; status?: number; message: string };

export const SHORTEST_PASSWORD = 6;
export const LONGEST_PASSWORD_BYTES = 72;
const TAKEN = new Set(['user_already_exists', 'email_exists']);

export function problemBefore(mode: Mode, email: string, emailIsValid: boolean, password: string): Problem | null {
  if (!email.trim()) return { at: 'email', text: 'Type your email.' };
  if (!emailIsValid) return { at: 'email', text: 'That doesn’t look like a whole email address.' };
  if (!password) return { at: 'password', text: mode === 'in' ? 'Type your password.' : 'Pick a password.' };
  if (mode === 'up' && password.length < SHORTEST_PASSWORD) return { at: 'password', text: `Use at least ${SHORTEST_PASSWORD} characters.` };
  if (mode === 'up' && new TextEncoder().encode(password).length > LONGEST_PASSWORD_BYTES) return { at: 'password', text: 'That password is too long. Try a shorter one.' };
  return null;
}

export function problemFrom({ code, status, message }: AuthFailure, online: boolean): Problem {
  if (!online) return { at: 'form', text: 'You’re offline. Try again once you’re connected.' };
  switch (code) {
    case 'invalid_credentials': return { at: 'password', text: 'That email and password don’t match.' };
    case 'weak_password': return { at: 'password', text: 'That password is too easy to guess. Try a longer one.' };
    case 'email_address_invalid':
    case 'validation_failed': return { at: 'email', text: 'That email address can’t be used. Check the spelling.' };
    case 'email_not_confirmed': return { at: 'form', text: 'Check your email for a link to confirm your account, then sign in.' };
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit': return { at: 'form', text: 'Too many tries. Wait a minute, then try again.' };
  }
  if (!status || status >= 500) return { at: 'form', text: 'Couldn’t reach Penciled. Try again in a moment.' };
  return { at: 'form', text: message };
}

export async function enter(mode: Mode, email: string, password: string): Promise<Outcome> {
  const signIn = () => supabase.auth.signInWithPassword({ email, password });
  if (mode === 'in') {
    const { error } = await signIn();
    return error ? { problem: problemFrom(error, isOnline()) } : { signedIn: true };
  }
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error && TAKEN.has(error.code ?? '')) {
    const { error: refused } = await signIn();
    if (!refused) return { signedIn: true };
    if (refused.code === 'invalid_credentials') return { problem: { at: 'password', mode: 'in', text: 'You already have an account with this email, but the password is different.' } };
    return { problem: problemFrom(refused, isOnline()) };
  }
  if (error) return { problem: problemFrom(error, isOnline()) };
  return data.session ? { signedIn: true } : { notice: 'Check your email for a link to confirm your account, then sign in.' };
}
