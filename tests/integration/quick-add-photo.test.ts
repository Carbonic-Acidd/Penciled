import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../api/quick-add';
import { resetToken } from '../../server/tokens';
import { createServiceClient } from '../../server/supabase';
import { MAX_PHOTO_BYTES, PHOTO_UNREADABLE } from '../../shared/photo';
import { accessToken, CS_3500_ID, DEV_USER_ID, OTHER_USER_ID, signIn, supabaseUp } from './helpers';

const IMAGE = Buffer.from('not really a jpeg').toString('base64');
const realFetch = globalThis.fetch;

const post = (token: string | null, image: string = IMAGE) =>
  POST(new Request('http://localhost/api/quick-add?photo', {
    method: 'POST',
    headers: { ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json' },
    body: JSON.stringify({ image }),
  }));

function gemini(reply: Response) {
  const asked: string[] = [];
  vi.stubEnv('GEMINI_API_KEY', 'test-key');
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    if (!String(input instanceof Request ? input.url : input).includes('generativelanguage')) return realFetch(input, init);
    asked.push(String(init?.body));
    return reply;
  });
  return asked;
}

const saying = (items: unknown[]) => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ items }) }] } }] });
const found = (over: object) => ({ kind: 'assignment', title: 'HW', date: '2027-03-12', startTime: null, endTime: null, location: null, classId: null, ...over });

describe.skipIf(!supabaseUp)('POST /api/quick-add?photo', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends the picture with only the caller’s current classes, and returns the good items', async () => {
    const token = await accessToken(await signIn('dev@penciled.local'));
    const asked = gemini(saying([found({ classId: CS_3500_ID }), found({ title: 'Bad', date: 'soon' }), found({ title: 'Foreign', classId: OTHER_USER_ID })]));
    const res = await post(token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [found({ classId: CS_3500_ID }), found({ title: 'Foreign' })] });
    expect(asked[0]).toContain(`"inline_data":{"mime_type":"image/jpeg","data":"${IMAGE}"}`);
    expect(asked[0]).toContain(CS_3500_ID);
  });

  it('never offers another user’s class', async () => {
    const token = await accessToken(await signIn('other@penciled.local'));
    const asked = gemini(saying([found({ classId: CS_3500_ID })]));
    expect(await (await post(token)).json()).toEqual({ items: [found({})] });
    expect(asked[0]).not.toContain(CS_3500_ID);
  });

  it('keeps the picture out of the Gemini log', async () => {
    const token = await accessToken(await signIn('dev@penciled.local'));
    gemini(saying([]));
    vi.stubEnv('GEMINI_LOG', 'true');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    expect(await (await post(token)).json()).toEqual({ items: [] });
    const logged = log.mock.calls.join('\n');
    expect(logged).toContain('image/jpeg (17 bytes)');
    expect(logged).not.toContain(IMAGE);
  });

  it('says it couldn’t read the photo without a key or when Gemini is busy', async () => {
    const token = await accessToken(await signIn('dev@penciled.local'));
    vi.stubEnv('GEMINI_API_KEY', '');
    const noKey = await post(token);
    expect([noKey.status, await noKey.json()]).toEqual([503, { error: PHOTO_UNREADABLE }]);
    gemini(new Response('quota', { status: 429 }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await post(token)).status).toBe(503);
  });

  it('takes a session only, never the Shortcut’s quick-add key', async () => {
    const key = await resetToken(createServiceClient(), DEV_USER_ID, 'quick_add');
    const asked = gemini(saying([found({})]));
    expect((await post(key)).status).toBe(401);
    expect(asked).toEqual([]);
  });

  it('refuses a stranger, a body that isn’t base64 and a photo over the limit', async () => {
    const token = await accessToken(await signIn('dev@penciled.local'));
    const asked = gemini(saying([]));
    expect((await post(null)).status).toBe(401);
    expect((await post(token, 'data:image/jpeg;base64,abc')).status).toBe(400);
    expect((await post(token, Buffer.alloc(MAX_PHOTO_BYTES + 1).toString('base64'))).status).toBe(413);
    expect(asked).toEqual([]);
  });
});
