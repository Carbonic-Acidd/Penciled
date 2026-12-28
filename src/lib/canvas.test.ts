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

const { cachedCanvas, fetchCanvas } = await import('./canvas');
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
