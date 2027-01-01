import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../api/quick-add';
import { quickAdd } from '../../server/quick-add/quick-add';
import { createServiceClient } from '../../server/supabase';
import { resetToken } from '../../server/tokens';
import { MAX_TEXT } from '../../shared/quick-add';
import { addDays, todayIn } from '../../shared/time';
import { formatDate } from '../../src/lib/format';
import { accessToken, DEV_USER_ID, signIn, supabaseUp } from './helpers';

const send = vi.hoisted(() => vi.fn(async (_userId: string, _message: { title: string; body: string; url: string }) => ({ reachedApple: true })));
vi.mock('../../server/push/sender', () => ({ getPushSender: () => ({ send }) }));
vi.mock('../../server/gemini', () => ({ geminiEnabled: () => false, geminiJson: async () => null }));
vi.mock('../../server/quick-add/quick-add', { spy: true });

const post = (key: string, body: string) =>
  POST(new Request('http://localhost/api/quick-add', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body }));
const say = (key: string, text: string) => post(key, JSON.stringify({ text }));

describe.skipIf(!supabaseUp)('a quick add from the Action button that fails says so', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({ reachedApple: true });
  });

  it('pushes the reason and the words it heard, and leaves nothing for the shortcut to show', async () => {
    const res = await say(await resetToken(service, DEV_USER_ID, 'quick_add'), 'um');
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'Didn’t catch that, so nothing was added.' });
    expect(send.mock.calls).toEqual([[DEV_USER_ID, { title: 'Failed: Didn’t catch that.', body: '“um”', url: '/' }]]);
  });

  it.each([
    ['silence', JSON.stringify({ text: '  ' }), 'Failed: Didn’t hear anything.'],
    ['no words at all', '{}', 'Failed: Didn’t hear anything.'],
    ['a speech', JSON.stringify({ text: 'a'.repeat(MAX_TEXT + 1) }), 'Failed: That’s too long to add at once.'],
    ['a broken request', 'not json', 'Failed: Couldn’t read the message.'],
  ])('pushes a reason for %s', async (_, body, title) => {
    const res = await post(await resetToken(service, DEV_USER_ID, 'quick_add'), body);
    expect(res.status).toBe(400);
    expect(send.mock.calls).toEqual([[DEV_USER_ID, { title, body: '', url: '/' }]]);
  });

  it('pushes when the server breaks partway, without the raw error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(quickAdd).mockRejectedValueOnce(new Error('connection to 10.0.0.1 lost'));
    const res = await say(await resetToken(service, DEV_USER_ID, 'quick_add'), 'Dentist friday 3pm');
    expect(res.status).toBe(500);
    expect(send.mock.calls).toEqual([[DEV_USER_ID, { title: 'Failed: Penciled had a problem. Try again in a minute.', body: '“Dentist friday 3pm”', url: '/' }]]);
  });

  it('gives the shortcut the line to show when no iPhone got the push', async () => {
    send.mockResolvedValue({ reachedApple: false });
    const key = await resetToken(service, DEV_USER_ID, 'quick_add');
    expect(await (await say(key, 'um')).json()).toMatchObject({ alert: 'Failed: Didn’t catch that.' });
    expect(await (await say(key, 'test')).json()).toMatchObject({ alert: 'Penciled is connected. Nothing was added.' });
    const inTwoDays = formatDate(addDays(todayIn('America/New_York'), 2), { weekday: 'long' });
    const added = await (await say(key, `Dentist ${inTwoDays} 3pm`)).json();
    expect(added.alert).toMatch(new RegExp(`^Dentist ${inTwoDays.slice(0, 3)}`));
    await service.from('events').delete().eq('id', added.id).eq('user_id', DEV_USER_ID);
  });

  it('gives the shortcut the line to show for a key it doesn’t know, and pushes to nobody', async () => {
    const old = await resetToken(service, DEV_USER_ID, 'quick_add');
    await resetToken(service, DEV_USER_ID, 'quick_add');
    const res = await say(old, 'Dentist friday 3pm');
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ alert: 'Failed: This key doesn’t work. Make a new one in Penciled’s Settings.' });
    expect(send).not.toHaveBeenCalled();
  });

  it('pushes nothing for the in-app bar, which shows its own error', async () => {
    const res = await say(await accessToken(await signIn('dev@penciled.local')), 'um');
    expect(await res.json()).toEqual({ error: 'Didn’t catch that, so nothing was added.' });
    expect(send).not.toHaveBeenCalled();
  });
});
