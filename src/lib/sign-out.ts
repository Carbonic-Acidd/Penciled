import { clearCache } from './cache';
import { clearOutbox, notIn, stopOutbox } from './outbox';
import { turnOffPush } from './push';
import { supabase } from './supabase';
import { clearMarks, marksNotIn, stopMarks } from './waiting-marks';

function forget(): Promise<unknown> {
  localStorage.removeItem('penciled.kept-words');
  return Promise.all([clearCache(), stopOutbox(), stopMarks(), Promise.race([turnOffPush().catch(() => {}), new Promise((r) => setTimeout(r, 3000))])]);
}

/**
 * Signs out and forgets this user's saved copy, waiting quick adds, kept words and this device's notifications, so the
 * next account on this device never sees them. Asks first if quick adds are still waiting to be sent. Offline, the
 * server can't be told: the session is dropped on this device only. Resolves false if the user chose to stay.
 */
export async function signOut(): Promise<boolean> {
  const n = notIn().length;
  if (n && !confirm(`${n === 1 ? 'A quick add is' : `${n} quick adds are`} still waiting to go in. Sign out and drop ${n === 1 ? 'it' : 'them'}?`)) return false;
  const marks = marksNotIn();
  if (marks && !confirm(`${marks === 1 ? 'An item you checked off is' : `${marks} items you checked off are`} still waiting to save. Sign out and drop ${marks === 1 ? 'that change' : 'those changes'}?`)) return false;
  await clearOutbox();
  await clearMarks();
  await forget();
  await supabase.auth.signOut({ scope: 'local' });
  return true;
}

// Signed out some other way (the session ended on another device, a refresh token revoked): forget too.
supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') void forget();
});
