export type PushMessage = { title: string; body: string; url: string };

export interface PushSender {
  send(userId: string, message: PushMessage): Promise<void>;
}

/**
 * Stub: logs what would be pushed. Browsers' subscriptions are already stored in push_subscriptions.
 * Swap: add the web-push package, write a sender that loads the user's subscriptions and sends with
 * VAPID_PRIVATE_KEY / VITE_VAPID_PUBLIC_KEY / VAPID_SUBJECT, and return it here when those are set.
 */
const logSender: PushSender = {
  async send(userId, message) {
    console.log(`[push] to ${userId}: ${message.title} | ${message.body} | ${message.url}`);
  },
};

export function getPushSender(): PushSender {
  return logSender;
}
