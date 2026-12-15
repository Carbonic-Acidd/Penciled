import { useEffect, useSyncExternalStore } from 'react';
import type { Tables, TablesUpdate } from '../../shared/database.types';
import { supabase } from './supabase';

export type Profile = Tables<'profiles'>;

// One shared copy of the signed-in user's profile, so a change in Settings shows everywhere.
let current: Profile | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function load() {
  loading ??= (async () => {
    const { data } = await supabase.from('profiles').select('*').single();
    current = data;
    emit();
  })();
  return loading;
}

supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') {
    current = null;
    loading = null;
    emit();
  }
});

export function useProfile(): Profile | null {
  const profile = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => current,
  );
  useEffect(() => {
    if (!current) void load();
  }, [profile]);
  return profile;
}

export async function updateProfile(changes: TablesUpdate<'profiles'>): Promise<void> {
  if (!current) await load();
  current = { ...current!, ...changes };
  emit();
  const { error } = await supabase.from('profiles').update(changes).eq('user_id', current.user_id);
  if (error) throw error;
}
