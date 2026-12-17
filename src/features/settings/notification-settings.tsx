import { useEffect, useState } from 'react';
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
  const [message, setMessage] = useState('');
  const [on, setOn] = useState(false);

  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker.getRegistration().then((reg) => reg?.pushManager.getSubscription())
      .then((sub) => setOn(!!sub && Notification.permission === 'granted'), () => {});
  }, [supported]);

  async function enable() {
    try {
      const key = import.meta.env.VITE_VAPID_PUBLIC_KEY;
      if (!key) return setMessage('Notifications aren’t set up on the server yet.');
      if ((await Notification.requestPermission()) !== 'granted') return setMessage('Notifications were not allowed. Turn them on in system settings.');
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The app isn’t ready yet. Reload the page and try again.')), 8000)),
      ]);
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
      const json = sub.toJSON();
      const { error } = await supabase.from('push_subscriptions').upsert(
        { endpoint: json.endpoint!, p256dh: json.keys!.p256dh, auth: json.keys!.auth },
        { onConflict: 'user_id,endpoint' },
      );
      if (error) throw error;
      setOn(true);
      setMessage('Notifications are on for this device.');
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  async function disable() {
    try {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (sub) {
        const { error } = await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
        if (error) throw error;
        await sub.unsubscribe();
      }
      setOn(false);
      setMessage('Notifications are off for this device.');
    } catch (e) {
      setMessage((e as Error).message);
    }
  }

  return (
    <div className="pref-item" id="notifications">
      <div className="pref-row">
        <span className="pref-label">
          Notifications
          <span className="pref-sub">
            {supported
              ? 'When a quick add goes through or something new lands in your Inbox, on this device.'
              : ios && !standalone
                ? 'On iPhone, first add Penciled to your Home Screen (Share, then Add to Home Screen) and open it from there.'
                : 'This browser doesn’t support notifications.'}
          </span>
        </span>
        {supported && <button type="button" className="btn small" onClick={on ? disable : enable}>{on ? 'Turn off' : 'Turn on'}</button>}
      </div>
      {message && <p className="setting-text" role="status">{message}</p>}
    </div>
  );
}
