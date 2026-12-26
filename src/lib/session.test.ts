import { beforeEach, describe, expect, it, vi } from 'vitest';

const A = { id: 'user-a', email: 'a@example.edu' };
const B = { id: 'user-b', email: 'b@example.edu' };
const net = vi.hoisted(() => ({ online: true, backOnline: () => {}, fetch: vi.fn() }));
vi.mock('./online', () => ({
  isOnline: () => net.online,
  onBackOnline: (l: () => void) => void (net.backOnline = l),
  trackedFetch: net.fetch,
}));

const store = new Map<string, string>();
const events = new Map<string, (e: { key: string | null }) => void>();
const tick = () => new Promise((r) => setTimeout(r, 0));
const sentAuth = () => net.fetch.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => JSON.parse(init.body).action);
const answer = (user: typeof A | null) => Response.json({ user });

async function open(saved: typeof A | null) {
  if (saved) store.set('penciled.user', JSON.stringify(saved));
  vi.resetModules();
  const session = await import('./session');
  const left = vi.fn();
  session.onSignedOut(left);
  return { ...session, left };
}

beforeEach(() => {
  store.clear();
  events.clear();
  net.online = true;
  net.fetch.mockReset().mockImplementation(async () => answer(null));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('localStorage', new Proxy({}, {
    get: (_, k) => ({ getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, v: string) => void store.set(key, v), removeItem: (key: string) => void store.delete(key) })[String(k)],
    ownKeys: () => [...store.keys()],
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  }));
  vi.stubGlobal('document', { addEventListener: () => {}, visibilityState: 'visible' });
  vi.stubGlobal('window', { addEventListener: (name: string, l: (e: { key: string | null }) => void) => void events.set(name, l) });
});

describe('opening the app', () => {
  it('opens at once from the saved sign-in, and stays in when the server can’t be reached or is failing', async () => {
    for (const result of [() => Promise.reject(new TypeError('Failed to fetch')), async () => new Response('', { status: 500 })]) {
      net.fetch.mockImplementation(result);
      const s = await open(A);
      s.startSession();
      expect(s.currentUser()).toEqual(A);
      await tick();
      expect(s.currentUser()).toEqual(A);
      expect(s.left).not.toHaveBeenCalled();
    }
  });

  it('signs out when the server says the session has ended', async () => {
    const s = await open(A);
    s.startSession();
    await tick();
    expect(s.currentUser()).toBeNull();
    expect(s.left).toHaveBeenCalledTimes(1);
    expect(store.has('penciled.user')).toBe(false);
  });

  it('picks up a session whose saved copy the browser cleared', async () => {
    net.fetch.mockResolvedValue(answer(A));
    const s = await open(null);
    s.startSession();
    await tick();
    expect(s.currentUser()).toEqual(A);
  });

  it('drops the sign-in Supabase left on the device, and that user’s data only if someone else signs in', async () => {
    const id = 'aaaaaaaa-0000-4000-8000-000000000001';
    for (const [next, times] of [[{ id, email: A.email }, 0], [B, 1]] as const) {
      store.clear();
      store.set('sb-abc-auth-token', `{"access_token":"x","user":{"id":"${id}","aud":"authenticated"}}`);
      const s = await open(null);
      s.startSession();
      await tick();
      expect(store.has('sb-abc-auth-token')).toBe(false);
      expect(s.left).not.toHaveBeenCalled();
      net.fetch.mockResolvedValueOnce(answer(next));
      await s.enter('sign-in', next.email, 'password123');
      expect(s.left).toHaveBeenCalledTimes(times);
      expect([...store.keys()]).toEqual(['penciled.user']);
    }
  });
});

describe('requests', () => {
  it('a refused one checks the session, and an old answer can’t undo a newer sign-in', async () => {
    const s = await open(A);
    net.fetch.mockResolvedValue(answer(A));
    s.startSession();
    await tick();
    let check = (_: Response) => {};
    net.fetch.mockReset()
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockImplementationOnce(() => new Promise<Response>((r) => (check = r)));
    await s.request('/api/tokens');
    events.get('storage')!({ key: 'other' });
    store.set('penciled.user', JSON.stringify(B));
    events.get('storage')!({ key: 'penciled.user' });
    expect(s.currentUser()).toEqual(B);
    check(answer(null));
    await tick();
    expect(s.currentUser()).toEqual(B);
  });
});

describe('leaving', () => {
  it('offline, signs out here at once and on the server once the connection is back', async () => {
    net.fetch.mockResolvedValue(answer(A));
    const s = await open(A);
    s.startSession();
    await tick();
    net.online = false;
    await s.leave();
    expect(s.currentUser()).toBeNull();
    expect(sentAuth()).toEqual([]);
    net.online = true;
    net.backOnline();
    await tick();
    expect(sentAuth()).toEqual(['sign-out']);
    expect(s.currentUser()).toBeNull();
    expect(store.size).toBe(0);
  });

  it('a sign-out still owed is finished before anyone else signs in, and never opens the old account', async () => {
    store.set('penciled.sign-out-due', '1');
    const order: string[] = [];
    net.fetch.mockImplementation(async (_path, init) => {
      const { action } = init?.body ? JSON.parse(init.body) : { action: 'check' };
      await tick();
      order.push(action);
      return answer(action === 'sign-in' ? B : null);
    });
    const s = await open(null);
    s.startSession();
    expect(s.currentUser()).toBeNull();
    await s.enter('sign-in', B.email, 'password123');
    expect(order).toEqual(['sign-out', 'sign-in']);
    expect(s.currentUser()).toEqual(B);
  });

  it('a sign-in that is the first request to get through again keeps its session', async () => {
    net.fetch.mockResolvedValue(answer(A));
    const s = await open(A);
    s.startSession();
    await tick();
    net.online = false;
    await s.leave();
    let cookie = 'old';
    const ended: string[] = [];
    net.fetch.mockImplementation(async (_path, init) => {
      const { action } = init?.body ? JSON.parse(init.body) : { action: 'check' };
      if (action === 'sign-out') ended.push(cookie);
      if (action === 'sign-in') cookie = 'new';
      if (!net.online) {
        net.online = true;
        net.backOnline();
      }
      return answer(action === 'sign-in' ? B : null);
    });
    await s.enter('sign-in', B.email, 'password123');
    await tick();
    expect(ended).not.toContain('new');
    expect(s.currentUser()).toEqual(B);
  });

  it('nobody signs in while an owed sign-out can’t reach the server', async () => {
    store.set('penciled.sign-out-due', '1');
    net.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    const s = await open(null);
    s.startSession();
    await expect(s.enter('sign-in', B.email, 'password123')).rejects.toThrow('Couldn’t reach Penciled');
    expect(sentAuth()).not.toContain('sign-in');
  });

  it('follows another tab that signs out', async () => {
    net.fetch.mockResolvedValue(answer(A));
    const s = await open(A);
    s.startSession();
    await tick();
    store.delete('penciled.user');
    events.get('storage')!({ key: 'penciled.user' });
    expect(s.currentUser()).toBeNull();
    expect(s.left).toHaveBeenCalledTimes(1);
  });
});
