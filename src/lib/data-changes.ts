import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../shared/database.types';

export function onDataChanges(client: SupabaseClient<Database>, userId: string, changed: () => void, ready?: () => void): () => void {
  let channel: RealtimeChannel | undefined;
  let stopped = false;
  let missed = false;
  const join = () => {
    if (stopped) return;
    channel = client
      .channel(`data-changes:${userId}`, { config: { private: true } })
      .on('postgres_changes', { event: 'INSERT', schema: 'public' }, changed)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public' }, changed)
      .on('broadcast', { event: 'deleted' }, changed)
      .subscribe((status) => {
        if (status !== 'SUBSCRIBED') {
          missed = true;
          return;
        }
        if (missed) changed();
        missed = false;
        ready?.();
      });
  };
  client.realtime.setAuth().then(join, join);
  return () => {
    stopped = true;
    if (channel) void client.removeChannel(channel);
  };
}
