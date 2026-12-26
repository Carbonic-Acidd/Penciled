import { useSyncExternalStore } from 'react';
import { USER_HEADER, type SignedInUser } from '../../shared/auth';
import { isOnline, onBackOnline, trackedFetch } from './online';

const SAVED_USER = 'penciled.user';
const SIGN_OUT_DUE = 'penciled.sign-out-due';
const SUPABASE_USER = 'penciled.supabase-user';
const CHECK_EVERY_MS = 12 * 3_600_000;

function savedUser(): SignedInUser | null {
  try {
    const user = JSON.parse(localStorage.getItem(SAVED_USER) ?? 'null') as SignedInUser | null;
    return user?.id && user.email ? user : null;
  } catch {
    return null;
  }
}

let user: SignedInUser | null | undefined;
let generation = 0;
let checkedAt = 0;
let checking: Promise<void> | null = null;
let leaving: Promise<void> | null = null;
const listeners = new Set<() => void>();
const onLeave = new Set<() => void>();

function setUser(next: SignedInUser | null) {
  generation++;
  const before = user?.id ?? (next && localStorage.getItem(SUPABASE_USER));
  const left = !!before && before !== next?.id;
  if (next) localStorage.removeItem(SUPABASE_USER);
  if (next) localStorage.setItem(SAVED_USER, JSON.stringify(next));
  else localStorage.removeItem(SAVED_USER);
  if (next?.id !== user?.id || user === undefined) user = next;
  if (left) onLeave.forEach((l) => l());
  listeners.forEach((l) => l());
}

export const currentUser = () => user ?? null;

export function useUser(): SignedInUser | null | undefined {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => user);
}

export const onSignedOut = (listener: () => void) => void onLeave.add(listener);

const errorOf = (body: { error?: string }, status: number) => Object.assign(new Error(body.error ?? `Request failed (${status})`), { status });

async function postAuth(body: Record<string, string>): Promise<SignedInUser | null> {
  const res = await trackedFetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw errorOf(answer, res.status);
  return answer.user ?? null;
}

function finishSignOut(): Promise<void> {
  leaving ??= postAuth({ action: 'sign-out' }).then(() => localStorage.removeItem(SIGN_OUT_DUE), () => {}).finally(() => void (leaving = null));
  return leaving;
}

async function askWhoIsIn(): Promise<void> {
  if (localStorage.getItem(SIGN_OUT_DUE)) {
    await finishSignOut();
    if (user === undefined) setUser(null);
    return;
  }
  const asked = generation;
  try {
    const res = await trackedFetch('/api/auth', { cache: 'no-store' });
    if (!res.ok) throw new Error(`Couldn’t check the sign-in (${res.status})`);
    const answer = await res.json() as { user: SignedInUser | null };
    checkedAt = Date.now();
    if (asked === generation) setUser(answer.user);
  } catch (e) {
    console.warn(e);
    if (user === undefined) setUser(null);
  }
}

export function checkSession(): Promise<void> {
  checking ??= askWhoIsIn().finally(() => void (checking = null));
  return checking;
}

export async function enter(action: 'sign-in' | 'sign-up', email: string, password: string): Promise<void> {
  await Promise.allSettled([checking, leaving]);
  if (localStorage.getItem(SIGN_OUT_DUE)) await finishSignOut();
  if (localStorage.getItem(SIGN_OUT_DUE)) throw new Error('Couldn’t reach Penciled. Check your connection and try again.');
  const entered = await postAuth({ action, email, password });
  checkedAt = Date.now();
  setUser(entered);
}

export async function leave(): Promise<void> {
  localStorage.setItem(SIGN_OUT_DUE, '1');
  setUser(null);
  if (isOnline()) await finishSignOut();
}

export async function request(path: string, init: RequestInit = {}, asUser?: string): Promise<Response> {
  const id = currentUser()?.id;
  if (asUser !== undefined && id !== asUser) throw Object.assign(new Error('Signed in as someone else.'), { status: 401 });
  const res = await trackedFetch(path, { ...init, headers: { ...init.headers, ...(id && { [USER_HEADER]: id }) } });
  if (res.status === 401 && id && id === currentUser()?.id) void checkSession();
  return res;
}

export async function answerOf<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw errorOf(body, res.status);
  return body as T;
}

function forgetSupabase() {
  for (const key of Object.keys(localStorage).filter((k) => /^sb-.+-auth-token/.test(k))) {
    const id = /"user":\{"id":"([0-9a-f-]{36})"/.exec(localStorage.getItem(key) ?? '')?.[1];
    if (id) localStorage.setItem(SUPABASE_USER, id);
    localStorage.removeItem(key);
  }
}

export function startSession(): void {
  forgetSupabase();
  const signedOut = !!localStorage.getItem(SIGN_OUT_DUE);
  user = signedOut ? null : savedUser() ?? (isOnline() ? undefined : null);
  void checkSession();
  onBackOnline(() => void checkSession());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && user && Date.now() - checkedAt > CHECK_EVERY_MS) void checkSession();
  });
  window.addEventListener('storage', (e) => {
    if (e.key === SAVED_USER || e.key === null) setUser(savedUser());
  });
}
