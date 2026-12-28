import { createECDH } from 'node:crypto';
import { sendNotification, setVapidDetails } from 'web-push';
import { createServiceClient, type Db } from '../supabase.js';

const PUSH_ENDPOINT = /^https:\/\/(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))\//;

const APPLE_ENDPOINT = /^https:\/\/([a-z0-9-]+\.)*push\.apple\.com\//;

export type PushMessage = { title: string; body: string; url: string };

export interface PushSender {
  send(userId: string, message: PushMessage): Promise<{ reachedApple: boolean }>;
}

/** Used when VAPID keys aren't set (local dev, tests): logs what would be pushed. */
const logSender: PushSender = {
  async send(userId, message) {
    console.log(`[push] to ${userId}: ${message.title} | ${message.body} | ${message.url}`);
    return { reachedApple: false };
  },
};

/**
 * Sends to every device the user turned notifications on for. Never throws: a failed push must not
 * fail the quick add, sync or upload that triggered it. Devices that unsubscribed (404/410) are removed.
 * Uses the service client (callers include the cron and token requests), so it filters by user_id.
 */
export function webPushSender(db: Db): PushSender {
  return {
    async send(userId, message) {
      try {
        const { data: subs, error } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', userId);
        if (error) throw error;
        const reached = await Promise.all(
          (subs ?? []).map(async (s) => {
            const drop = () => db.from('push_subscriptions').delete().eq('id', s.id).eq('user_id', userId);
            if (!PUSH_ENDPOINT.test(s.endpoint)) {
              await drop();
              return false;
            }
            try {
              await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(message), { timeout: 10_000 });
              return APPLE_ENDPOINT.test(s.endpoint);
            } catch (e) {
              const status = (e as { statusCode?: number }).statusCode;
              if (status === 404 || status === 410) await drop();
              else console.error(`[push] send failed (${status ?? 'no status'})`, e);
              return false;
            }
          }),
        );
        return { reachedApple: reached.includes(true) };
      } catch (e) {
        console.error('[push] could not send', e);
        return { reachedApple: false };
      }
    },
  };
}

function setVapidKeys(privateKey: string, subject: string) {
  // Derive the public key: VITE_ vars aren't in process.env in local dev (see vite.config.ts).
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(privateKey, 'base64url');
  setVapidDetails(subject, ecdh.getPublicKey('base64url'), privateKey);
}

export function getPushSender(): PushSender {
  const { VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = process.env;
  if (!privateKey || !subject) return logSender;
  try {
    setVapidKeys(privateKey, subject);
  } catch (e) {
    console.error('[push] the VAPID keys don’t work, so nothing can be pushed', e);
    return logSender;
  }
  return webPushSender(createServiceClient());
}
