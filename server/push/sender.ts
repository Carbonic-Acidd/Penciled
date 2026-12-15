export type PushMessage = { title: string; body: string; url: string };

export interface PushSender {
  send(userId: string, message: PushMessage): Promise<void>;
}

/** Stub: logs what would be pushed. Swap: a web-push sender when VAPID keys are set (see PLAN.md). */
const logSender: PushSender = {
  async send(userId, message) {
    console.log(`[push] to ${userId}: ${message.title} | ${message.body} | ${message.url}`);
  },
};

export function getPushSender(): PushSender {
  return logSender;
}
