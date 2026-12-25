import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { client } from '../../lib/client';
import { isOnline } from '../../lib/online';
import { SESSION_KEY } from '../../lib/session-key';

/**
 * The session saved on this device, as supabase-js stored it. Offline with an expired access token, getSession()
 * retries the refresh for about 30s and then answers null although the session is still saved; the app opens from
 * this instead (there's nothing to fetch anyway), and supabase-js refreshes it once the connection is back.
 */
function savedSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as Session | null;
    return s?.user?.id && s.refresh_token ? s : null;
  } catch {
    return null;
  }
}

/** A null session that only means the server couldn't be asked: keep the saved one. */
const orSaved = (s: Session | null, signedOut = false) => s ?? (!signedOut && !isOnline() ? savedSession() : null);

const fromEmailLink = () => /[#&]access_token=/.test(location.hash);

/** undefined while loading, null when signed out. */
export function useSession(loadApp: () => Promise<unknown>): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(() => savedSession() ?? (fromEmailLink() ? undefined : null));
  useEffect(() => {
    let live = true;
    let stop = () => {};
    const listen = async () => {
      if (localStorage.getItem(SESSION_KEY) !== null) await loadApp().catch(() => {});
      const { supabase } = await client.load();
      if (!live) return;
      const { data } = supabase.auth.onAuthStateChange((event, s) => setSession(orSaved(s, event === 'SIGNED_OUT')));
      stop = () => data.subscription.unsubscribe();
    };
    listen().catch(() => setSession((s) => s ?? null));
    return () => {
      live = false;
      stop();
    };
  }, [loadApp]);
  return session;
}
