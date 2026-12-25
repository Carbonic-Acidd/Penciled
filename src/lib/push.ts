import { supabase } from './supabase';

export async function turnOffPush(): Promise<void> {
  const sub = 'serviceWorker' in navigator ? await (await navigator.serviceWorker.getRegistration())?.pushManager?.getSubscription() : null;
  if (!sub) return;
  const [deleted, unsubscribed] = await Promise.allSettled([supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint), sub.unsubscribe()]);
  if (deleted.status === 'rejected') throw deleted.reason;
  if (deleted.value.error) throw deleted.value.error;
  if (unsubscribed.status === 'rejected') throw unsubscribed.reason;
}
