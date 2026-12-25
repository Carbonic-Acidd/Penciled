import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const showNotification = vi.fn(async () => {});

async function push(message: object) {
  const handlers = new Map<string, (event: object) => void>();
  runInNewContext(readFileSync('public/push-sw.js', 'utf8'), {
    self: { registration: { showNotification }, addEventListener: (type: string, handler: (event: object) => void) => handlers.set(type, handler) },
  });
  handlers.get('push')?.({ data: { json: () => message }, waitUntil: () => {} });
}

it('gives a tagged push its tag, so a second copy replaces the first without buzzing', async () => {
  await push({ title: 'Due tomorrow: Essay at 5pm', body: 'CS 3500', url: '/?view=day', tag: 'due-2027-01-13' });
  expect(showNotification).toHaveBeenLastCalledWith('Due tomorrow: Essay at 5pm', { data: { url: '/?view=day' }, body: 'CS 3500', tag: 'due-2027-01-13' });
});

it('shows a push without a tag as before', async () => {
  await push({ title: 'Added: Dentist', url: '/' });
  expect(showNotification).toHaveBeenLastCalledWith('Added: Dentist', { data: { url: '/' } });
});
