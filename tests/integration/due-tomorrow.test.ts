import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as cronGet } from '../../api/cron/due-tomorrow';
import { sendDueTomorrow } from '../../server/push/due-tomorrow';
import type { PushMessage } from '../../server/push/sender';
import { createServiceClient, type Db } from '../../server/supabase';
import { DEV_USER_ID, OTHER_USER_ID, supabaseUp } from './helpers';

const call = (secret?: string) => cronGet(new Request('http://localhost/api/cron/due-tomorrow', { headers: secret ? { Authorization: `Bearer ${secret}` } : {} }));

afterEach(() => vi.unstubAllEnvs());

describe('GET /api/cron/due-tomorrow', () => {
  it('refuses a missing or wrong secret, and everyone when CRON_SECRET is unset', async () => {
    vi.stubEnv('CRON_SECRET', 'cron-test-secret');
    expect((await call()).status).toBe(401);
    expect((await call('cron-test-secreT')).status).toBe(401);
    vi.stubEnv('CRON_SECRET', '');
    expect((await call()).status).toBe(401);
    expect((await call('undefined')).status).toBe(401);
  });

  it.skipIf(!supabaseUp)('runs with the right secret', async () => {
    vi.stubEnv('CRON_SECRET', 'cron-test-secret');
    vi.stubEnv('VAPID_PRIVATE_KEY', '');
    const res = await call('cron-test-secret');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ failed: 0 });
  });
});

describe.skipIf(!supabaseUp)('sendDueTomorrow', () => {
  const now = new Date('2031-01-14T23:20:00Z');
  const tomorrowNight = '2031-01-16T04:59:00Z';
  const users = [DEV_USER_ID, OTHER_USER_ID];
  let service: Db;
  let timezones: Map<string, string>;
  const semesterIds: string[] = [];
  const classIds = new Map<string, string>();

  const must = <T>({ data, error }: { data: T; error: unknown }): NonNullable<T> => {
    if (error || !data) throw error ?? new Error('no data');
    return data;
  };
  const subscribe = (...ids: string[]) =>
    service.from('push_subscriptions').insert(ids.map((user_id) => ({ user_id, endpoint: `https://fcm.googleapis.com/fcm/send/due-${user_id}`, p256dh: 'p', auth: 'a' }))).throwOnError();
  const add = (user_id: string, title: string, over: { due_at?: string; is_completed?: boolean } = {}) =>
    service.from('coursework').insert({ user_id, class_id: classIds.get(user_id)!, kind: 'assignment', title, due_at: tomorrowNight, ...over }).throwOnError();
  async function run() {
    const sent: { userId: string; message: PushMessage }[] = [];
    const result = await sendDueTomorrow(service, { now, sender: { send: async (userId, message) => {
      sent.push({ userId, message });
    } } });
    return { result, sent };
  }

  beforeAll(async () => {
    service = createServiceClient();
    timezones = new Map(must(await service.from('profiles').select('user_id, timezone').in('user_id', users)).map((p) => [p.user_id, p.timezone]));
    for (const user_id of users) {
      const dates = { user_id, start_date: '2031-01-06', end_date: '2031-04-30' };
      const semester = must(await service.from('semesters').insert({ ...dates, name: 'Due tomorrow test' }).select('id').single());
      semesterIds.push(semester.id);
      const cls = must(await service.from('classes').insert({ ...dates, semester_id: semester.id, name: user_id === DEV_USER_ID ? 'Dev class' : 'Other class' }).select('id').single());
      classIds.set(user_id, cls.id);
    }
  });

  beforeEach(async () => {
    await service.from('push_subscriptions').delete().in('user_id', users).throwOnError();
    await service.from('coursework').delete().in('class_id', [...classIds.values()]).throwOnError();
    await service.from('profiles').update({ timezone: 'America/New_York' }).in('user_id', users).throwOnError();
  });

  afterAll(async () => {
    await service.from('push_subscriptions').delete().in('user_id', users);
    await service.from('semesters').delete().in('id', semesterIds);
    for (const [id, timezone] of timezones) await service.from('profiles').update({ timezone }).eq('user_id', id);
  });

  it('sends each user only their own work', async () => {
    await subscribe(...users);
    await add(DEV_USER_ID, 'Dev essay');
    await add(OTHER_USER_ID, 'Other lab');
    const { result, sent } = await run();
    expect(result).toEqual({ users: 2, sent: 2, failed: 0 });
    const to = new Map(sent.map((s) => [s.userId, s.message]));
    expect(to.get(DEV_USER_ID)).toMatchObject({ title: 'Due tomorrow: Dev essay at 11:59pm', body: 'Dev class' });
    expect(to.get(OTHER_USER_ID)).toMatchObject({ title: 'Due tomorrow: Other lab at 11:59pm', body: 'Other class' });
  });

  it('sends one message to a user with two devices', async () => {
    await subscribe(DEV_USER_ID);
    await service.from('push_subscriptions').insert({ user_id: DEV_USER_ID, endpoint: 'https://web.push.apple.com/due-second', p256dh: 'p', auth: 'a' }).throwOnError();
    await add(DEV_USER_ID, 'Dev essay');
    expect((await run()).sent).toHaveLength(1);
  });

  it('leaves out done work, and work on other days', async () => {
    await subscribe(DEV_USER_ID);
    await add(DEV_USER_ID, 'Finished', { is_completed: true });
    await add(DEV_USER_ID, 'Today', { due_at: '2031-01-15T04:59:00Z' });
    await add(DEV_USER_ID, 'Thursday', { due_at: '2031-01-16T05:00:00Z' });
    await add(DEV_USER_ID, 'Open');
    expect((await run()).sent.map((s) => [s.message.title, s.message.body])).toEqual([['Due tomorrow: Open at 11:59pm', 'Dev class']]);
  });

  it('sends nothing when nothing is due, and nothing without a subscription', async () => {
    await subscribe(DEV_USER_ID);
    await add(DEV_USER_ID, 'Finished', { is_completed: true });
    await add(OTHER_USER_ID, 'No notifications here');
    expect(await run()).toEqual({ result: { users: 1, sent: 0, failed: 0 }, sent: [] });
  });

  it('skips a user whose clock says night or morning', async () => {
    await subscribe(...users);
    await add(DEV_USER_ID, 'Dev essay');
    await add(OTHER_USER_ID, 'Other lab');
    await service.from('profiles').update({ timezone: 'Europe/London' }).eq('user_id', DEV_USER_ID).throwOnError();
    expect((await run()).sent.map((s) => s.userId)).toEqual([OTHER_USER_ID]);
  });

  it('keeps going when one user fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await subscribe(...users);
    await add(DEV_USER_ID, 'Dev essay');
    await add(OTHER_USER_ID, 'Other lab');
    await service.from('profiles').update({ timezone: 'Not/AZone' }).eq('user_id', DEV_USER_ID).throwOnError();
    const { result, sent } = await run();
    expect(result).toEqual({ users: 2, sent: 1, failed: 1 });
    expect(sent.map((s) => s.userId)).toEqual([OTHER_USER_ID]);
  });
});
