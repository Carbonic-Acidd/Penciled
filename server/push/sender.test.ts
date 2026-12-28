import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendNotification } from 'web-push';
import type { Db } from '../supabase.js';
import { getPushSender, webPushSender } from './sender.js';

vi.mock('web-push', { spy: true });
const send = vi.mocked(sendNotification);

type Row = { id: string; endpoint: string; p256dh: string; auth: string; user_id?: string };
let subs: Row[] = [
  { id: 'a', endpoint: 'https://fcm.googleapis.com/fcm/send/a', p256dh: 'pa', auth: 'xa' },
  { id: 'b', endpoint: 'https://web.push.apple.com/b', p256dh: 'pb', auth: 'xb' },
];
const others: Row[] = [
  { id: 'y', user_id: 'u2', endpoint: 'https://fcm.googleapis.com/fcm/send/y', p256dh: 'py', auth: 'xy' },
  { id: 'z', user_id: 'u2', endpoint: 'http://example.com/z', p256dh: 'pz', auth: 'xz' },
];

// Just enough of supabase-js for the sender: select by user, delete by id + user.
function fakeDb() {
  const deleted: string[] = [];
  const rows = () => [...subs.map((r) => ({ user_id: 'u1', ...r })), ...others];
  const where = (filters: [string, string][]) => rows().filter((r) => filters.every(([c, v]) => r[c as keyof Row] === v));
  const db = {
    from: () => ({
      select: () => ({ eq: async (c: string, v: string) => ({ data: where([[c, v]]), error: null }) }),
      delete: () => ({ eq: (c1: string, v1: string) => ({ eq: async (c2: string, v2: string) => void deleted.push(...where([[c1, v1], [c2, v2]]).map((r) => r.id)) }) }),
    }),
  } as unknown as Db;
  return { db, deleted };
}

const message = { title: 'Added: Dentist', body: 'Tap to view or undo.', url: '/' };

describe('getPushSender', () => {
  it.each([
    ['subject', { VAPID_PRIVATE_KEY: Buffer.alloc(32, 1).toString('base64url'), VAPID_SUBJECT: 'me@example.com' }],
    ['private key', { VAPID_PRIVATE_KEY: 'nope', VAPID_SUBJECT: 'mailto:me@example.com' }],
  ])('a bad VAPID %s counts as not sent, so it can’t fail an add that was already saved', async (_, env) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    try {
      expect(await getPushSender().send('u1', message)).toEqual({ reachedApple: false });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('webPushSender', () => {
  beforeEach(() => send.mockReset().mockResolvedValue({ statusCode: 201, body: '', headers: {} }));

  it('sends the message to every subscribed device', async () => {
    const { db } = fakeDb();
    await webPushSender(db).send('u1', message);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith({ endpoint: subs[0].endpoint, keys: { p256dh: 'pa', auth: 'xa' } }, JSON.stringify(message), expect.objectContaining({ timeout: expect.any(Number) }));
  });

  it('removes a device that unsubscribed and swallows other errors', async () => {
    const { db, deleted } = fakeDb();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    send.mockRejectedValueOnce(Object.assign(new Error('gone'), { statusCode: 410 })).mockRejectedValueOnce(Object.assign(new Error('boom'), { statusCode: 500 }));
    await expect(webPushSender(db).send('u1', message)).resolves.toEqual({ reachedApple: false });
    expect(deleted).toEqual(['a']);
  });

  it('says whether an Apple device got it: another laptop alone, a failed iPhone or no device doesn’t count', async () => {
    const { db } = fakeDb();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const boom = Object.assign(new Error('boom'), { statusCode: 500 });
    send.mockRejectedValueOnce(boom);
    expect(await webPushSender(db).send('u1', message)).toEqual({ reachedApple: true });
    send.mockResolvedValueOnce({ statusCode: 201, body: '', headers: {} }).mockRejectedValueOnce(boom);
    expect(await webPushSender(db).send('u1', message)).toEqual({ reachedApple: false });
    expect(await webPushSender(db).send('nobody', message)).toEqual({ reachedApple: false });
  });

  it('skips and removes endpoints that are not https on a known push service', async () => {
    const saved = subs;
    subs = [
      ...saved,
      { id: 'c', endpoint: 'http://fcm.googleapis.com/fcm/send/c', p256dh: 'pc', auth: 'xc' },
      { id: 'd', endpoint: 'https://169.254.169.254/latest', p256dh: 'pd', auth: 'xd' },
      { id: 'e', endpoint: 'https://fcm.googleapis.com.evil.example/x', p256dh: 'pe', auth: 'xe' },
      { id: 'f', endpoint: 'https://fcm.googleapis.com:8443/x', p256dh: 'pf', auth: 'xf' },
      { id: 'g', endpoint: 'not a url', p256dh: 'pg', auth: 'xg' },
      { id: 'h', endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/h', p256dh: 'ph', auth: 'xh' },
      { id: 'i', endpoint: 'https://wns2-par02p.notify.windows.com/w/?token=i', p256dh: 'pi', auth: 'xi' },
      { id: 'j', endpoint: 'https://jmt17.google.com/fcm/send/j', p256dh: 'pj', auth: 'xj' },
    ];
    try {
      const { db, deleted } = fakeDb();
      await webPushSender(db).send('u1', message);
      expect(send.mock.calls.map(([sub]) => sub.endpoint)).toEqual([saved[0].endpoint, saved[1].endpoint, subs[7].endpoint, subs[8].endpoint, subs[9].endpoint]);
      expect(deleted).toEqual(['c', 'd', 'e', 'f', 'g']);
    } finally {
      subs = saved;
    }
  });
});
