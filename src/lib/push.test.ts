import { expect, it, vi } from 'vitest';
import { turnOffPush } from './push';

vi.mock('./supabase', () => ({
  supabase: { from: () => ({ delete: () => ({ eq: async () => ({ error: new Error('permission denied') }) }) }) },
}));

it('reports a failed delete, and still unsubscribes the browser', async () => {
  const unsubscribe = vi.fn(async () => true);
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => ({ pushManager: { getSubscription: async () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', unsubscribe }) } }) } });
  await expect(turnOffPush()).rejects.toThrow('permission denied');
  expect(unsubscribe).toHaveBeenCalled();
});
