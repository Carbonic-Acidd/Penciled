import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendNotification } from 'web-push';
import type { Db } from '../supabase.js';
import { webPushSender } from './sender.js';

vi.mock('web-push', () => ({ sendNotification: vi.fn(), setVapidDetails: vi.fn() }));
const send = vi.mocked(sendNotification);

const subs = [
  { id: 'a', endpoint: 'https://push.example/a', p256dh: 'pa', auth: 'xa' },
  { id: 'b', endpoint: 'https://push.example/b', p256dh: 'pb', auth: 'xb' },
];

// Just enough of supabase-js for the sender: select by user, delete by id + user.
function fakeDb() {
  const deleted: string[] = [];
  const db = {
    from: () => ({
      select: () => ({ eq: async () => ({ data: subs, error: null }) }),
      delete: () => ({ eq: (_c: string, id: string) => ({ eq: async () => void deleted.push(id) }) }),
    }),
  } as unknown as Db;
  return { db, deleted };
}

const message = { title: 'Added: Dentist', body: 'Tap to view or undo.', url: '/' };

describe('webPushSender', () => {
  beforeEach(() => send.mockReset());

  it('sends the message to every subscribed device', async () => {
    const { db } = fakeDb();
    await webPushSender(db).send('u1', message);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith({ endpoint: subs[0].endpoint, keys: { p256dh: 'pa', auth: 'xa' } }, JSON.stringify(message));
  });

  it('removes a device that unsubscribed and swallows other errors', async () => {
    const { db, deleted } = fakeDb();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    send.mockRejectedValueOnce(Object.assign(new Error('gone'), { statusCode: 410 })).mockRejectedValueOnce(Object.assign(new Error('boom'), { statusCode: 500 }));
    await expect(webPushSender(db).send('u1', message)).resolves.toBeUndefined();
    expect(deleted).toEqual(['a']);
  });
});
