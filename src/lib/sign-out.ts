import { clearCache } from './cache';
import { clearOutbox, isWaiting, waiting } from './outbox';
import { supabase } from './supabase';

/**
 * Signs out and forgets this user's saved copy and waiting quick adds, so the next account on this device never sees
 * them. Asks first if quick adds are still waiting to be sent. Offline, the server can't be told: the session is
 * dropped on this device only. Resolves false if the user chose to stay.
 */
export async function signOut(): Promise<boolean> {
  const n = waiting().filter(isWaiting).length;
  if (n && !confirm(`${n === 1 ? 'A quick add is' : `${n} quick adds are`} still waiting for a connection. Sign out and drop ${n === 1 ? 'it' : 'them'}?`)) return false;
  await Promise.all([clearCache(), clearOutbox()]);
  const { error } = await supabase.auth.signOut();
  if (error) await supabase.auth.signOut({ scope: 'local' });
  return true;
}

// Signed out some other way (the session ended on another device, a refresh token revoked): forget too.
supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') void Promise.all([clearCache(), clearOutbox()]);
});
