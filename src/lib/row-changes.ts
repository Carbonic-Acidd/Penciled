import { RealtimeClient } from '@supabase/realtime-js';
import { accessToken, auth, authedFetch } from './auth';
import { ANON_KEY, SUPABASE_URL } from './supabase-env';

const realtime = new RealtimeClient(new URL('realtime/v1', SUPABASE_URL).href.replace(/^http/, 'ws'), {
  params: { apikey: ANON_KEY },
  accessToken,
  fetch: authedFetch,
});
auth.onAuthStateChange(() => void realtime.setAuth());

export function onRowChange(changed: () => void): () => void {
  const channel = realtime
    .channel('data-changes')
    .on('postgres_changes', { event: '*', schema: 'public' }, changed)
    .subscribe();
  return () => void realtime.removeChannel(channel);
}
