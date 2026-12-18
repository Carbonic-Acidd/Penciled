import { useEffect } from 'react';
import type { Tables, TablesUpdate } from '../../shared/database.types';
import { read, revalidate, setCached, useCached } from './cache';
import { isOnline, OFFLINE_EDIT } from './online';
import { nudgeStatusBar } from './status-bar';
import { supabase } from './supabase';

export type Profile = Tables<'profiles'>;

// One shared copy of the signed-in user's profile (in the shared cache, saved on the device so the timezone and
// settings are there offline), so a change in Settings shows everywhere.
const KEY = 'profile';

/** Light or dark on <html> (styles.css keys off data-theme) and the browser bar, mirrored for index.html's pre-paint script. */
function applyTheme(theme: string) {
  const dark = theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#252523' : '#FCF8EC');
  localStorage.setItem('penciled-theme', dark ? 'dark' : 'light');
  nudgeStatusBar(); // the strip changed color with no fade: have the iPhone status bar read it
}

async function fetchProfile(): Promise<Profile> {
  const { data, error } = await supabase.from('profiles').select('*').single();
  if (error) throw error;
  return data;
}

supabase.auth.onAuthStateChange((event) => event === 'SIGNED_OUT' && applyTheme('light'));

export function useProfile(): Profile | null {
  return useCached(KEY, fetchProfile, { keep: 1 }).data ?? null;
}

/** Keeps the page's light or dark in step with the profile (mounted once, by the app). */
export function useProfileTheme(): void {
  const theme = useProfile()?.theme;
  // No column yet (migration not applied): keep the local choice.
  useEffect(() => void (theme && applyTheme(theme)), [theme]);
}

/**
 * Changes the profile everywhere at once, then saves it. Offline it changes nothing and throws OFFLINE_EDIT (the
 * saved copy on the device must never hold a change the server doesn't have); a failed save puts the old values back.
 */
export async function updateProfile(changes: TablesUpdate<'profiles'>): Promise<void> {
  if (!isOnline()) throw new Error(OFFLINE_EDIT);
  if (!read<Profile>(KEY).data) await revalidate(KEY);
  const current = read<Profile>(KEY).data;
  if (!current) throw new Error('Couldn’t load your settings.');
  const before = Object.fromEntries(Object.keys(changes).map((k) => [k, current[k as keyof Profile]]));
  setCached<Profile>(KEY, (p) => ({ ...p!, ...changes }));
  const { error } = await supabase.from('profiles').update(changes).eq('user_id', current.user_id);
  if (error) {
    setCached<Profile>(KEY, (p) => ({ ...p!, ...before }));
    throw new Error(isOnline() ? error.message : OFFLINE_EDIT);
  }
  // A refetch that started before the save landed may have brought the old values back: put the change on top again.
  setCached<Profile>(KEY, (p) => ({ ...p!, ...changes }));
}
