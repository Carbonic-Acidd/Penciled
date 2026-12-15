import { useState } from 'react';
import { supabase } from '../../lib/supabase';

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const raw = atob(base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '='));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Turn on Web Push once per device. iPhone needs the app on the Home Screen first. */
export function NotificationSettings() {
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  const [message, setMessage] = useState(supported && Notification.permission === 'granted' ? 'Notifications are allowed on this device.' : '');

  async function enable() {
    try {
      const key = import.meta.env.VITE_VAPID_PUBLIC_KEY;
      if (!key) return setMessage('Push isn’t set up on the server yet (no VAPID key).');
      if ((await Notification.requestPermission()) !== 'granted') return setMessage('Notifications were not allowed. Turn them on in system settings.');
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The app’s service worker isn’t running; reload and try again.')), 8000)),
      ]);
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
      const json = sub.toJSON();
      const { error } = await supabase.from('push_subscriptions').upsert(
        { endpoint: json.endpoint!, p256dh: json.keys!.p256dh, auth: json.keys!.auth },
        { onConflict: 'user_id,endpoint' },
      );
      if (error) throw error;
      setMessage('Notifications are on for this device.');
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  return (
    <section className="card" id="notifications">
      <h3>Notifications</h3>
      <p className="muted">Quick-add confirmations (with Undo) and new items in the review list.</p>
      {!supported ? (
        <p>{ios && !standalone ? 'On iPhone: Share → Add to Home Screen, open StayAhead from there, then come back here.' : 'This browser doesn’t support push notifications.'}</p>
      ) : (
        <button type="button" onClick={enable}>Turn on notifications</button>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
