import type { AuthChangeEvent, GoTrueClient, Session } from '@supabase/auth-js';
import { trackedFetch } from './online';
import { ANON_KEY } from './supabase-env';

type Listener = (event: AuthChangeEvent, session: Session | null) => void;

let loaded: GoTrueClient | undefined;
let loading: Promise<GoTrueClient> | undefined;
const listeners = new Map<Listener, () => void>();

function listen(client: GoTrueClient, listener: Listener) {
  listeners.set(listener, client.onAuthStateChange(listener).data.subscription.unsubscribe);
}

function client(): Promise<GoTrueClient> {
  return (loading ??= import('./auth-client').then(
    ({ authClient }) => {
      loaded = authClient;
      for (const listener of listeners.keys()) listen(authClient, listener);
      return authClient;
    },
    (e: unknown) => {
      loading = undefined;
      throw e;
    },
  ));
}

export const auth = {
  getSession: async () => (await client()).getSession(),
  getUser: async () => (await client()).getUser(),
  signInWithPassword: async (...args: Parameters<GoTrueClient['signInWithPassword']>) => (await client()).signInWithPassword(...args),
  signUp: async (...args: Parameters<GoTrueClient['signUp']>) => (await client()).signUp(...args),
  signOut: async (...args: Parameters<GoTrueClient['signOut']>) => (await client()).signOut(...args),
  onAuthStateChange(listener: Listener): () => void {
    listeners.set(listener, () => {});
    if (loaded) listen(loaded, listener);
    else client().catch(() => {});
    return () => {
      listeners.get(listener)?.();
      listeners.delete(listener);
    };
  },
};

export const accessToken = async (): Promise<string> => (await auth.getSession()).data.session?.access_token ?? ANON_KEY;

export const authedFetch: typeof fetch = async (input, init) => {
  const token = await accessToken();
  const headers = new Headers(init?.headers);
  if (!headers.has('apikey')) headers.set('apikey', ANON_KEY);
  if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`);
  return trackedFetch(input, { ...init, headers });
};
