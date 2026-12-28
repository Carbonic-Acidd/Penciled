import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../../api/quick-add';
import { geminiEnabled, geminiJson } from '../../server/gemini';
import { loadSnapshot } from '../../server/quick-add/context';
import { createServiceClient } from '../../server/supabase';
import { resetToken } from '../../server/tokens';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { accessToken, DEV_USER_ID, MATH_2331_ID, OTHER_USER_ID, signIn, supabaseUp } from './helpers';

const send = vi.hoisted(() => vi.fn(async (_userId: string, _message: { title: string; body: string; url: string }) => ({ reachedApple: true })));
vi.mock('../../server/push/sender', () => ({ getPushSender: () => ({ send }) }));
vi.mock('../../server/gemini', () => ({ geminiEnabled: vi.fn(() => false), geminiJson: vi.fn(async () => null) }));

const TZ = 'America/New_York';
const TITLE = 'Zither lesson';

const post = (key: string, text: string, requestId?: string, answers = true) => POST(new Request('http://localhost/api/quick-add', {
  method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text, requestId, ...(answers ? { answers } : {}) }),
}));

describe.skipIf(!supabaseUp)('quick add answers questions and writes nothing', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const tomorrow = addDays(todayIn(TZ), 1);
  let session = '';

  const written = async () => {
    const tables = ['events', 'coursework', 'occurrence_completions', 'quick_add_batches', 'quick_add_requests'] as const;
    return Promise.all(tables.map(async (table) => (await service.from(table).select('user_id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID).throwOnError()).count));
  };
  const lesson = (user_id: string, title: string) => service.from('events')
    .insert({ user_id, title, starts_at: zonedToUtc(tomorrow, '06:00', TZ).toISOString(), duration_minutes: 30, location: 'Room 9' }).throwOnError();

  beforeAll(async () => {
    session = await accessToken(await signIn('dev@penciled.local'));
    await lesson(DEV_USER_ID, TITLE);
    await lesson(OTHER_USER_ID, 'Someone else’s zither');
  });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(geminiEnabled).mockReturnValue(false);
    vi.mocked(geminiJson).mockResolvedValue(null);
    send.mockResolvedValue({ reachedApple: true });
  });
  afterAll(async () => {
    await service.from('events').delete().in('user_id', [DEV_USER_ID, OTHER_USER_ID]).like('title', '%ither%');
  });

  it.each(['what do i have tomorrow', 'am i free tomorrow at 6:15am', 'when is my zither lesson', 'whats next', 'whats due this week', 'do i have class monday'])('“%s”', async (text) => {
    const before = await written();
    const res = await post(session, text, randomUUID());
    expect(res.status).toBe(200);
    const answer = await res.json();
    expect(answer).toMatchObject({ action: 'answer', summary: expect.any(String), heading: expect.any(String), days: expect.any(Array), url: expect.stringMatching(/^\/\?view=day/) });
    expect(JSON.stringify(answer)).not.toContain('Someone else');
    expect(await written()).toEqual(before);
    expect(send).not.toHaveBeenCalled();
  });

  it('never spends Gemini on a question it can read by itself', async () => {
    vi.mocked(geminiEnabled).mockReturnValue(true);
    const answer = await (await post(session, 'when is my zither lesson', randomUUID())).json();
    expect(answer.summary).toBe('Zither lesson: tomorrow 6–6:30am at Room 9');
    expect(geminiJson).not.toHaveBeenCalled();
  });

  it('answers what only Gemini could read, from the calendar, and lets go of the request', async () => {
    vi.mocked(geminiEnabled).mockReturnValue(true);
    vi.mocked(geminiJson).mockResolvedValue({ reading: 'ok', assumptions: [], actions: [{ op: 'answer', said: 'zither thingy again', ask: 'when', target: { type: 'event', ids: [], words: 'zither lesson' } }] });
    const before = await written();
    const answer = await (await post(session, 'zither thingy again, which hour', randomUUID())).json();
    expect(answer).toMatchObject({ action: 'answer', summary: 'Zither lesson: tomorrow 6–6:30am at Room 9' });
    expect(await written()).toEqual(before);
  });

  it('tells an app from before answers in the error it already shows, and the Shortcut as always', async () => {
    const before = await written();
    const old = await post(session, 'when is my zither lesson', randomUUID(), false);
    expect(old.status).toBe(422);
    expect(await old.json()).toEqual({ error: 'Zither lesson: tomorrow 6–6:30am at Room 9' });
    const long = await (await post(session, 'what do i have this month', randomUUID(), false)).json();
    const full = await (await post(session, 'what do i have this month')).json();
    expect(full.body).not.toBe('');
    expect(long).toEqual({ error: `${full.summary}\n${full.body}` });
    expect(await written()).toEqual(before);
    const shortcut = await post(await resetToken(service, DEV_USER_ID, 'quick_add'), 'when is my zither lesson', undefined, false);
    expect(await shortcut.json()).toMatchObject({ action: 'answer' });
  });

  it('gives Gemini what it can’t fully read, and never guesses without it', async () => {
    const text = 'do i have anything before class tomorrow';
    expect((await post(session, text, randomUUID())).status).toBe(422);
    vi.mocked(geminiEnabled).mockReturnValue(true);
    vi.mocked(geminiJson).mockResolvedValue({ reading: 'ok', assumptions: [], actions: [{ op: 'answer', said: text, ask: 'agenda', date: tomorrow, time: '05:00', toTime: '07:00' }] });
    expect((await (await post(session, text, randomUUID())).json()).summary).toContain('Zither lesson 6am');
  });

  it.each(['is yoga canceled', 'is zither lesson canceled', 'is zither lesson tomorrow', 'does zither lesson meet tomorrow', 'am i free all day friday', 'how busy am i friday', 'hows friday', 'was i free friday', 'do i have anything friday? if not add gym at 5', 'will i be free friday at 2', 'which class is at 8 thursday', 'do i need to be anywhere tomorrow at 3', 'any exams before february', 'any events next weekend', 'class tomorrow?', 'exam next week?', 'hw due friday?', 'linear algebra tomorrow?'])('writes nothing for “%s”', async (text) => {
    vi.mocked(geminiEnabled).mockReturnValue(true);
    vi.mocked(geminiJson).mockResolvedValue({ reading: 'ok', assumptions: [], actions: [{ op: 'add_event', said: text, title: 'Wrong', date: tomorrow }] });
    const before = await written();
    await post(session, text, randomUUID());
    expect(await written()).toEqual(before);
  });

  it.each(['my class friday at 6pm', 'my lecture thursday 5pm', 'dinner with zither friday 7pm?'])('still adds “%s”', async (text) => {
    const result = await (await post(session, text)).json();
    expect(result.action).toBe('add');
    await service.from('events').delete().eq('user_id', DEV_USER_ID).eq('id', result.id).throwOnError();
  });

  it('knows every canceled class, past the most rows one read returns', async () => {
    const marks = Array.from({ length: 1200 }, (_, i) => ({ user_id: DEV_USER_ID, class_id: MATH_2331_ID, occurrence_date: addDays(tomorrow, -30), occurrence_time: `${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}` }));
    await service.from('occurrence_completions').insert(marks).throwOnError();
    try {
      const { completions } = await loadSnapshot(service, DEV_USER_ID, new Date());
      expect(completions.filter((c) => c.class_id === MATH_2331_ID && c.occurrence_date === addDays(tomorrow, -30))).toHaveLength(1200);
    } finally {
      await service.from('occurrence_completions').delete().eq('user_id', DEV_USER_ID).eq('class_id', MATH_2331_ID).throwOnError();
    }
  });

  it('refuses a question it can’t work out, even when Gemini would add it', async () => {
    const before = await written();
    for (const gemini of [false, true]) {
      vi.mocked(geminiEnabled).mockReturnValue(gemini);
      vi.mocked(geminiJson).mockResolvedValue({ reading: 'ok', assumptions: [], actions: [{ op: 'add_event', said: 'what should i wear friday', title: 'What should I wear', date: tomorrow }] });
      const res = await post(session, 'what should i wear friday?', randomUUID());
      expect(res.status).toBe(422);
      expect(await res.json()).toEqual({ error: 'Penciled can’t answer that one, so nothing was added.' });
    }
    expect(await written()).toEqual(before);
  });

  it.each([
    'add zither tuning tomorrow at 5am and what do i have tomorrow',
    'what do i have tomorrow and add zither tuning at 5am',
    'zither tuning tomorrow 5am, when is my dentist?',
  ])('adds the other half of “%s” and says the question was skipped', async (text) => {
    const result = await (await post(session, text)).json();
    expect(result).toMatchObject({ action: 'add', title: 'Zither tuning', skipped: [expect.stringMatching(/^Skipped “(what do i have tomorrow|when is my dentist\?)”$/)] });
    expect(result.items).toHaveLength(1);
    await service.from('events').delete().eq('user_id', DEV_USER_ID).eq('id', result.id).throwOnError();
  });

  it('asks for one question at a time', async () => {
    const res = await post(session, 'am i free friday and whats due tomorrow');
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe('Ask one thing at a time. Nothing was added.');
  });

  it('answers the Action button with a push: the answer on top, the rest under it', async () => {
    const key = await resetToken(service, DEV_USER_ID, 'quick_add');
    const answer = await (await post(key, 'When is my zither lesson?')).json();
    expect(answer.alert).toBeUndefined();
    expect(send.mock.calls).toEqual([[DEV_USER_ID, { title: 'Zither lesson: tomorrow 6–6:30am at Room 9', body: '', url: answer.days[0].items[0].url }]]);
    send.mockResolvedValue({ reachedApple: false });
    expect((await (await post(key, 'When is my zither lesson?')).json()).alert).toBe('Zither lesson: tomorrow 6–6:30am at Room 9');
    send.mockClear();
    await post(key, 'when is my kazoo lesson');
    expect(send.mock.calls[0][1]).toEqual({ title: 'Failed: Couldn’t find kazoo lesson on your calendar.', body: '“when is my kazoo lesson”', url: '/' });
  });
});
