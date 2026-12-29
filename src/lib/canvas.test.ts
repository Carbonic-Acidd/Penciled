import { beforeEach, expect, it, vi } from 'vitest';

const { answers, auth } = vi.hoisted(() => ({
  answers: [] as ((status: object) => void)[],
  auth: { change: (_event: string) => {} },
}));
vi.mock('./api', () => ({ api: () => new Promise((resolve) => answers.push(resolve)) }));
vi.mock('./data-events', () => ({ notifyDataChanged: () => {} }));
vi.mock('./supabase', () => ({
  supabase: {
    from: () => ({ select: () => ({ order: async () => ({ data: [] }) }) }),
    auth: { onAuthStateChange: (listener: (event: string) => void) => (auth.change = listener) },
  },
}));

const { cachedCanvas, fetchCanvas, setCanvasConnected } = await import('./canvas');
const status = (hint: string) => ({ connected: true, usingFixtures: false, hint });

beforeEach(() => {
  auth.change('SIGNED_OUT');
  answers.length = 0;
});

it('drops an answer that lands after sign-out', async () => {
  const first = fetchCanvas();
  auth.change('SIGNED_OUT');
  answers[0](status('first'));
  await first;
  expect(cachedCanvas()).toBeNull();
});

it('asks again for the next account while the last one’s request is still out', async () => {
  const first = fetchCanvas();
  auth.change('SIGNED_OUT');
  const second = fetchCanvas();
  expect(answers).toHaveLength(2);
  answers[1](status('second'));
  expect((await second).status?.hint).toBe('second');
  answers[0](status('first'));
  await first;
  expect(cachedCanvas()?.status?.hint).toBe('second');
});

const checkFails = (n: number) => answers[n](Promise.reject(new Error('down')));

it('keeps the last known status when a later check fails', async () => {
  const first = fetchCanvas();
  answers[0](status('first'));
  await first;
  const second = fetchCanvas(true);
  checkFails(1);
  expect((await second).status?.hint).toBe('first');
});

it('says nothing about a connection it never managed to check', async () => {
  const first = fetchCanvas();
  checkFails(0);
  expect((await first).status).toBeNull();
});

it('stays disconnected when the check after Disconnect fails', async () => {
  const first = fetchCanvas();
  answers[0](status('first'));
  await first;
  setCanvasConnected(false);
  const second = fetchCanvas(true);
  checkFails(1);
  expect((await second).status?.connected).toBe(false);
});
