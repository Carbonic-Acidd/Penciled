import { useEffect, useSyncExternalStore } from 'react';
import type { Tables, TablesUpdate } from '../../shared/database.types';
import { nudgeStatusBar } from './status-bar';
import { supabase } from './supabase';

export type Profile = Tables<'profiles'>;

// One shared copy of the signed-in user's profile, so a change in Settings shows everywhere.
let current: Profile | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Light or dark on <html> (styles.css keys off data-theme) and the browser bar, mirrored for index.html's pre-paint script. */
function applyTheme(theme: string) {
  const dark = theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#252523' : '#FCF8EC');
  localStorage.setItem('penciled-theme', dark ? 'dark' : 'light');
  nudgeStatusBar(); // the strip changed color with no fade: have the iPhone status bar read it
}

function load() {
  loading ??= (async () => {
    const { data } = await supabase.from('profiles').select('*').single();
    current = data;
    if (data?.theme) applyTheme(data.theme); // no column yet (migration not applied): keep the local choice
    emit();
  })();
  return loading;
}

supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT' || event === 'SIGNED_IN') {
    if (event === 'SIGNED_OUT') applyTheme('light');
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
  if (changes.theme) applyTheme(changes.theme);
  emit();
  const { error } = await supabase.from('profiles').update(changes).eq('user_id', current.user_id);
  if (error) throw error;
}
