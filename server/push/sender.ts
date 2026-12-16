import { createECDH } from 'node:crypto';
import { sendNotification, setVapidDetails } from 'web-push';
import { createServiceClient, type Db } from '../supabase.js';

export type PushMessage = { title: string; body: string; url: string };

export interface PushSender {
  send(userId: string, message: PushMessage): Promise<void>;
}

/** Used when VAPID keys aren't set (local dev, tests): logs what would be pushed. */
const logSender: PushSender = {
  async send(userId, message) {
    console.log(`[push] to ${userId}: ${message.title} | ${message.body} | ${message.url}`);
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
        await Promise.all(
          (subs ?? []).map(async (s) => {
            try {
              await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(message));
            } catch (e) {
              const status = (e as { statusCode?: number }).statusCode;
              if (status === 404 || status === 410) await db.from('push_subscriptions').delete().eq('id', s.id).eq('user_id', userId);
              else console.error(`[push] send failed (${status ?? 'no status'})`, e);
            }
          }),
        );
      } catch (e) {
        console.error('[push] could not send', e);
      }
    },
  };
}

export function getPushSender(): PushSender {
  const { VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: subject } = process.env;
  if (!privateKey || !subject) return logSender;
  // Derive the public key: VITE_ vars aren't in process.env in local dev (see vite.config.ts).
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(privateKey, 'base64url');
  setVapidDetails(subject, ecdh.getPublicKey('base64url'), privateKey);
  return webPushSender(createServiceClient());
}
