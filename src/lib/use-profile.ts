import { useEffect } from 'react';
import type { Tables, TablesUpdate } from '../../shared/database.types';
import { read, revalidate, setCached, useCached } from './cache';
import { isOnline, OFFLINE_EDIT } from './online';
import { nudgeStatusBar } from './status-bar';
import { supabase } from './supabase';
import { DEVICE_DARK, resolveTheme, themeChoice } from './theme';
import { useMediaQuery } from './use-media-query';

export type Profile = Tables<'profiles'>;

// One shared copy of the signed-in user's profile (in the shared cache, saved on the device so the timezone and
// settings are there offline), so a change in Settings shows everywhere.
const KEY = 'profile';

/** Light or dark on <html> (styles.css keys off data-theme) and the browser bar, mirrored for index.html's pre-paint script. */
function applyTheme(theme: string) {
  const choice = themeChoice(theme);
  const dark = resolveTheme(choice, matchMedia(DEVICE_DARK).matches) === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#252523' : '#FCF8EC');
  localStorage.setItem('penciled-theme', choice);
  nudgeStatusBar(); // the strip changed color with no fade: have the iPhone status bar read it
}

async function fetchProfile(): Promise<Profile> {
  const { data, error } = await supabase.from('profiles').select('*').single();
  if (error) throw error;
  return data;
}

// Saves still on their way, per field: the newest call that changed it, and the value the server is known to hold.
let calls = 0;
const newest = new Map<keyof Profile, number>();
const confirmed = new Map<keyof Profile, unknown>();

supabase.auth.onAuthStateChange((event) => {
  if (event !== 'SIGNED_OUT') return;
  applyTheme('light');
  // Saves still out belong to the user who left.
  newest.clear();
  confirmed.clear();
});

export function useProfile(): Profile | null {
  return useCached(KEY, fetchProfile, { keep: 1 }).data ?? null;
}

/** Keeps the page's light or dark in step with the profile (mounted once, by the app). */
export function useProfileTheme(): void {
  const theme = useProfile()?.theme;
  const deviceDark = useMediaQuery(DEVICE_DARK);
  // No column yet (migration not applied): keep the local choice.
  useEffect(() => void (theme && applyTheme(theme)), [theme, deviceDark]);
}

/**
 * Changes the profile everywhere at once, then saves it. Offline it changes nothing and throws OFFLINE_EDIT (the
 * saved copy on the device must never hold a change the server doesn't have); a failed save puts the old values back.
 */
export async function updateProfile(changes: TablesUpdate<'profiles'>, userId?: string): Promise<void> {
  if (!isOnline()) throw new Error(OFFLINE_EDIT);
  if (!read<Profile>(KEY).data) await revalidate(KEY);
  const current = read<Profile>(KEY).data;
  if (!current) throw new Error('Couldn’t load your settings.');
  if (userId !== undefined && current.user_id !== userId) throw new Error('Signed in as someone else.');
  const id = ++calls;
  const keys = Object.keys(changes) as (keyof Profile)[];
  for (const k of keys) {
    if (!newest.has(k)) confirmed.set(k, current[k]);
    newest.set(k, id);
  }
  setCached<Profile>(KEY, (p) => ({ ...p!, ...changes }));
  const { error } = await supabase.from('profiles').update(changes).eq('user_id', current.user_id);
  // Only fields no later call has changed since are this call's to settle.
  const mine = keys.filter((k) => newest.get(k) === id);
  const settle = (values: Partial<Profile>) => {
    // Signed out (maybe someone else in) while it was out: never write one user's fields into another's profile.
    if (read<Profile>(KEY).data?.user_id === current.user_id) setCached<Profile>(KEY, (p) => ({ ...p!, ...values }));
    for (const k of mine) {
      newest.delete(k);
      confirmed.delete(k);
    }
  };
  if (error) {
    settle(Object.fromEntries(mine.map((k) => [k, confirmed.get(k)])));
    throw new Error(isOnline() ? error.message : OFFLINE_EDIT);
  }
  // A newer change to the same field is still out: if it fails, it goes back to this one, which the server now has.
  for (const k of keys) if (newest.get(k) !== id) confirmed.set(k, changes[k]);
  // A refetch that started before the save landed may have brought the old values back: put the change on top again.
  settle(Object.fromEntries(mine.map((k) => [k, changes[k]])));
}
