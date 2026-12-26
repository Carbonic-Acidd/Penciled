import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../shared/database.types';

export function onDataChanges(client: SupabaseClient<Database>, userId: string, changed: () => void, ready?: () => void): () => void {
  const channel = client
    .channel(`data-changes:${userId}`, { config: { private: true } })
    .on('postgres_changes', { event: 'INSERT', schema: 'public' }, changed)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public' }, changed)
    .on('broadcast', { event: 'deleted' }, changed)
    .subscribe((status) => { if (status === 'SUBSCRIBED') ready?.(); });
  return () => void client.removeChannel(channel);
}
