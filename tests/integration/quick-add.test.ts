import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { POST } from '../../api/quick-add';
import { HttpError } from '../../server/http';
import { planQuickAdd, typedNow } from '../../server/quick-add/quick-add';
import { createServiceClient } from '../../server/supabase';
import { resetToken } from '../../server/tokens';
import { UNCLEAR_MESSAGE } from '../../shared/quick-add';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { accessToken, DEV_USER_ID, OTHER_USER_ID, signIn, supabaseUp } from './helpers';

const call = (auth: string, text: string, preview?: boolean) =>
  POST(new Request('http://localhost/api/quick-add', { method: 'POST', headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text, preview }) }));

describe.skipIf(!supabaseUp)('POST /api/quick-add', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const created: string[] = [];
  const completions: string[] = [];
  const startedAt = new Date().toISOString();
  afterAll(async () => {
    if (created.length) await service.from('events').delete().in('id', created);
    if (completions.length) await service.from('occurrence_completions').delete().in('id', completions);
    await service.from('quick_add_requests').delete().in('user_id', [DEV_USER_ID, OTHER_USER_ID]).gte('created_at', startedAt);
    // Also a CS 3500 completion a failed test wrote but never recorded.
    await service.from('occurrence_completions').delete().eq('user_id', DEV_USER_ID).eq('class_id', 'c0000000-0000-0000-0000-000000000001').gte('created_at', startedAt);
  });
  const count = async (table: 'events' | 'coursework' | 'occurrence_completions') =>
    (await service.from(table).select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID)).count;

  it('adds an event with a quick-add token and fills learned defaults', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const res = await call(token, 'Generate club meeting');
    expect(res.status).toBe(200);
    const body = await res.json();
    created.push(body.id);
    expect(body.title).toBe('Generate club meeting');
    expect(body.filled).toEqual(expect.arrayContaining(['time', 'duration', 'location']));
    expect(body.summary).toMatch(/^Generate club meeting at Curry Student Center (\w{3} )?7–8pm$/);
    const { data } = await service.from('events').select('user_id, source, location, duration_minutes').eq('id', body.id).single();
    expect(data).toEqual({ user_id: DEV_USER_ID, source: 'quick_add', location: 'Curry Student Center', duration_minutes: 60 });
  });

  it('colors an event with the saved color its title names, without Gemini', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const res = await call(token, "party at nate's house friday 9pm");
    expect(res.status).toBe(200);
    const body = await res.json();
    created.push(body.id);
    // The seed's saved "Parties" color.
    expect(body).toMatchObject({ type: 'event', color: '#9333ea', filled: expect.arrayContaining(['color']) });
    const { data } = await service.from('events').select('color').eq('id', body.id).single();
    expect(data?.color).toBe('#9333ea');
  });

  it('preview returns the plan and writes nothing', async () => {
    const before = [await count('events'), await count('coursework'), await count('occurrence_completions')];
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');

    const event = await (await call(token, 'Generate club meeting', true)).json();
    expect(event).toMatchObject({ type: 'event', kind: 'event', title: 'Generate club meeting', time: '19:00', durationMinutes: 60, location: 'Curry Student Center', class: null });
    expect(event.filled).toEqual(expect.arrayContaining(['time', 'duration', 'location']));
    expect(event.id).toBeUndefined();

    const hw = await (await call(token, 'CS 3500 assignment due friday', true)).json();
    expect(hw).toMatchObject({ type: 'coursework', kind: 'assignment', time: '23:59', class: { name: 'CS 3500 Object-Oriented Design' } });

    // An exam with no time starts when the class meets that day and lasts the meeting (MATH 2331 Thu 10:30–11:35).
    const exam = await (await call(token, 'lin alg exam thursday', true)).json();
    expect(exam).toMatchObject({ action: 'add', type: 'coursework', kind: 'exam', time: '10:30', durationMinutes: 65, class: { name: 'MATH 2331 Linear Algebra' } });

    // An exam or quiz on a class day takes the class's whole slot, whatever length is said; it says when, not "due".
    const quiz = await (await call(token, 'lin alg quiz thursday', true)).json();
    expect(quiz).toMatchObject({ kind: 'quiz', time: '10:30', durationMinutes: null, summary: expect.stringMatching(/ 10:30–11:35am$/) });
    expect(quiz.summary).not.toContain('due');
    const short = await (await call(token, 'lin alg exam thursday for 15 minutes', true)).json();
    expect(short).toMatchObject({ kind: 'exam', time: '10:30', durationMinutes: 65 });
    const inClass = await (await call(token, 'lin alg quiz thursday 11am', true)).json();
    expect(inClass).toMatchObject({ kind: 'quiz', time: '10:30' });
    // A time outside class (an evening midterm) is kept.
    const evening = await (await call(token, 'lin alg exam thursday 7pm', true)).json();
    expect(evening).toMatchObject({ kind: 'exam', time: '19:00' });

    const done = await (await call(token, 'cs 3500 class canceled thursday', true)).json();
    expect(done).toMatchObject({ action: 'done', type: 'class', id: 'c0000000-0000-0000-0000-000000000001', perOccurrence: true });

    expect([await count('events'), await count('coursework'), await count('occurrence_completions')]).toEqual(before);
  });

  it('an exam with no time on a twice-a-day class starts at the first meeting, even with a length said', async () => {
    // MATH 2331 gets an extra 7–7:50am Thursday meeting for this test (it already meets 10:30–11:35).
    const { data: extra } = await service.from('class_patterns').insert({
      user_id: DEV_USER_ID, class_id: 'c0000000-0000-0000-0000-000000000002', kind: 'meeting', weekdays: [4], start_time: '07:00', end_time: '07:50',
    }).select('id').single();
    try {
      const token = await resetToken(service, DEV_USER_ID, 'quick_add');
      const exam = await (await call(token, 'lin alg exam thursday for 2 hours', true)).json();
      expect(exam).toMatchObject({ kind: 'exam', time: '07:00', durationMinutes: 50 });
      // A time said in the second meeting goes there.
      expect(await (await call(token, 'lin alg quiz thursday 11am', true)).json()).toMatchObject({ kind: 'quiz', time: '10:30' });
    } finally {
      await service.from('class_patterns').delete().eq('id', extra!.id);
    }
  });

  it('marks a canceled class meeting done for that date only', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const res = await call(token, 'cs 3500 class canceled thursday');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ action: 'done', type: 'class', perOccurrence: true, summary: expect.stringMatching(/^Marked done: CS\s3500/) });
    expect(new Date(`${body.date}T00:00:00Z`).getUTCDay()).toBe(4);
    expect(body.url).toMatch(new RegExp(`open=class:c0000000-0000-0000-0000-000000000001:${body.date}T\\d{2}:45:00\\.000Z`));
    const { data } = await service.from('occurrence_completions').select('id, user_id, class_id, occurrence_date, occurrence_time').eq('class_id', 'c0000000-0000-0000-0000-000000000001').eq('occurrence_date', body.date).single();
    completions.push(data!.id);
    expect(data).toMatchObject({ user_id: DEV_USER_ID, occurrence_date: body.date, occurrence_time: '11:45:00' });
    expect(body.times).toEqual(['11:45']);
    expect((await call(token, 'cs 3500 class canceled thursday')).status).toBe(409);
  });

  it('writes nothing for gibberish', async () => {
    const before = [await count('events'), await count('coursework'), await count('occurrence_completions')];
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const res = await call(token, 'um');
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBeTruthy();
    expect([await count('events'), await count('coursework'), await count('occurrence_completions')]).toEqual(before);
  });

  it('rejects a wrong or reset token', async () => {
    const old = await resetToken(service, DEV_USER_ID, 'quick_add');
    await resetToken(service, DEV_USER_ID, 'quick_add');
    expect((await call(old, 'x')).status).toBe(401);
    expect((await call('not-a-real-token-but-long-enough', 'x')).status).toBe(401);
  });

  it('an ICS token cannot be used for quick add', async () => {
    const ics = await resetToken(service, DEV_USER_ID, 'ics');
    expect((await call(ics, 'Coffee tomorrow')).status).toBe(401);
  });

  it('accepts a session JWT and writes only for that user', async () => {
    const other = await signIn('other@penciled.local');
    const res = await call(await accessToken(other), 'Coffee chat tomorrow 3pm at Tatte');
    expect(res.status).toBe(200);
    const body = await res.json();
    created.push(body.id);
    const { data } = await service.from('events').select('user_id, location').eq('id', body.id).single();
    expect(data).toEqual({ user_id: OTHER_USER_ID, location: 'Tatte' });
  });

  const resend = (auth: string, text: string, requestId: string) => POST(new Request('http://localhost/api/quick-add', {
    method: 'POST', headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text, requestId }),
  }));
  const claimed = async (requestId: string) => (await service.from('quick_add_requests').select('result').eq('user_id', DEV_USER_ID).eq('id', requestId).single()).data;

  it('writes a resent request once and answers it with the first result', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const session = await accessToken(await signIn('dev@penciled.local'));
    for (const auth of [token, session]) {
      const requestId = randomUUID();
      const before = await count('events');
      const first = await resend(auth, 'Resent club meeting tomorrow 4pm', requestId);
      expect(first.status).toBe(200);
      const body = await first.json();
      created.push(body.id);
      const again = await resend(auth, 'Resent club meeting tomorrow 4pm', requestId);
      expect(again.status).toBe(200);
      expect(await again.json()).toEqual(body);
      expect(await count('events')).toBe(before! + 1);
    }
  });

  it('answers 503 and writes nothing while the first send of a request is still running', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const requestId = randomUUID();
    await service.from('quick_add_requests').insert({ user_id: DEV_USER_ID, id: requestId });
    const before = await count('events');
    const res = await resend(token, 'Resent club meeting tomorrow 4pm', requestId);
    expect(res.status).toBe(503);
    expect(await count('events')).toBe(before);
    expect(await claimed(requestId)).toEqual({ result: null });
  });

  it('takes over a request whose first send died, writes it once and keeps the answer', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const requestId = randomUUID();
    await service.from('quick_add_requests').insert({ user_id: DEV_USER_ID, id: requestId, created_at: new Date(Date.now() - 3 * 60_000).toISOString() });
    const before = await count('events');
    const res = await resend(token, 'Resent club meeting tomorrow 4pm', requestId);
    expect(res.status).toBe(200);
    const body = await res.json();
    created.push(body.id);
    expect(await count('events')).toBe(before! + 1);
    expect(await claimed(requestId)).toEqual({ result: body });
  });

  it('a request refused as unclear can be sent again and is refused the same way', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const requestId = randomUUID();
    for (let i = 0; i < 2; i++) {
      const res = await resend(token, 'um', requestId);
      expect(res.status).toBe(422);
    }
  });

  it('validates the body', async () => {
    const other = await signIn('other@penciled.local');
    expect((await call(await accessToken(other), '')).status).toBe(400);
    const bad = await POST(new Request('http://localhost/api/quick-add', { method: 'POST', headers: { Authorization: `Bearer ${await accessToken(other)}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'Lunch tomorrow', typedAt: 'yesterday' }) }));
    expect(bad.status).toBe(400);
  });

  it('reads a sentence queued offline as of when it was typed', async () => {
    const other = await signIn('other@penciled.local');
    const tz = 'America/New_York';
    const typedAt = new Date(Date.now() - 2 * 86_400_000);
    const res = await POST(new Request('http://localhost/api/quick-add', {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken(other)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Queued lunch tomorrow at noon', typedAt: typedAt.toISOString() }),
    }));
    expect(res.status).toBe(200);
    const body = await res.json();
    created.push(body.id);
    // "Tomorrow" from two days ago is yesterday, not tomorrow.
    expect(body.date).toBe(addDays(todayIn(tz, typedAt), 1));
  });
});

describe('typedNow', () => {
  const now = new Date('2026-12-18T15:00:00Z');
  it('uses the typed time within the last week', () => {
    expect(typedNow('2026-12-16T12:00:00Z', now).toISOString()).toBe('2026-12-16T12:00:00.000Z');
  });
  it('ignores a missing, future or over-a-week-old time', () => {
    expect(typedNow(undefined, now)).toBe(now);
    expect(typedNow('2026-12-19T12:00:00Z', now)).toBe(now);
    expect(typedNow('2026-12-10T12:00:00Z', now)).toBe(now);
  });
});

/** Seed IDs: CS 3500 meets Mon/Wed/Thu, MATH 2331 Mon/Wed/Thu. */
const CS = 'c0000000-0000-0000-0000-000000000001';
const LIN_ALG = 'c0000000-0000-0000-0000-000000000002';
const SEMESTER = 'a0000000-0000-0000-0000-000000000001';
const TZ = 'America/New_York';

// Fixtures get names nothing else on the dev user shares, so other data (other agents, a manual test) can't steal a match.
describe.skipIf(!supabaseUp)('quick add: cancel / mark done in plain words', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const today = todayIn(TZ);
  /** The first `weekday` on or after `from`. */
  const onOrAfter = (weekday: number, from = today) => addDays(from, (weekday - weekdayOf(from) + 7) % 7);
  const fridayThisWeek = addDays(today, 5 - weekdayOf(today)); // weeks start Sunday
  const ids = { herp: '', geo: '', designProblem: '', fieldNotes: '', ortho: '' };
  let token = '';

  const post = async (text: string, preview?: boolean) => {
    const res = await call(token, text, preview);
    return { status: res.status, body: await res.json() };
  };
  const counts = async () =>
    Promise.all((['events', 'coursework', 'occurrence_completions'] as const).map(async (t) => (await service.from(t).select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID)).count));
  /** "December 7th" for 2026-12-07. */
  const spoken = (date: string, withMonth = true) => {
    const day = Number(date.slice(8));
    const suffix = [11, 12, 13].includes(day) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] ?? 'th';
    const month = new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' }).toLowerCase();
    return withMonth ? `${month} ${day}${suffix}` : `the ${day}${suffix}`;
  };

  beforeAll(async () => {
    token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const cls = async (name: string, weekdays: number[], start_time: string, end_time: string) => {
      const { data, error } = await service.from('classes')
        .insert({ user_id: DEV_USER_ID, semester_id: SEMESTER, name, start_date: addDays(today, -90), end_date: addDays(today, 40) })
        .select('id').single();
      if (error) throw error;
      const { error: patternError } = await service.from('class_patterns').insert({ user_id: DEV_USER_ID, class_id: data.id, weekdays, start_time, end_time });
      if (patternError) throw patternError;
      return data.id;
    };
    ids.herp = await cls('HERP 9001 Herpetology Practicum', [1, 4], '08:00', '09:05');
    ids.geo = await cls('GEOM 9221 Geomechanics', [2, 5], '08:30', '09:35');
    const work = async (class_id: string, title: string, date: string) => {
      const { data, error } = await service.from('coursework')
        .insert({ user_id: DEV_USER_ID, class_id, kind: 'assignment', title, due_at: zonedToUtc(date, '23:59', TZ).toISOString() })
        .select('id').single();
      if (error) throw error;
      return data.id;
    };
    ids.designProblem = await work(ids.geo, 'Design Problem 47', fridayThisWeek);
    ids.fieldNotes = await work(ids.herp, 'Field Notes 5', addDays(today, 3));
    const { data, error } = await service.from('events')
      .insert({ user_id: DEV_USER_ID, title: 'Orthodontist', starts_at: zonedToUtc(addDays(today, 2), '10:00', TZ).toISOString(), duration_minutes: 60 })
      .select('id').single();
    if (error) throw error;
    ids.ortho = data.id;
  });

  // Undo whatever a test marked done, even when it failed halfway.
  afterEach(async () => {
    await service.from('occurrence_completions').delete().eq('user_id', DEV_USER_ID).in('class_id', [ids.herp, ids.geo, CS, LIN_ALG].filter(Boolean));
    await service.from('coursework').update({ is_completed: false, completed_at: null }).in('id', [ids.designProblem, ids.fieldNotes].filter(Boolean));
    if (ids.ortho) await service.from('events').update({ is_completed: false, completed_at: null }).eq('id', ids.ortho);
  });

  afterAll(async () => {
    // Deleting the classes removes their patterns, coursework and completions.
    await service.from('classes').delete().in('id', [ids.herp, ids.geo].filter(Boolean));
    if (ids.ortho) await service.from('events').delete().eq('id', ids.ortho);
  });

  it('"cancel my … class for december 7th": a past day said without a year marks that past meeting', async () => {
    const monday = onOrAfter(1, addDays(today, -13)); // a Monday 7–13 days ago
    const { status, body } = await post(`cancel my herp practicum class for ${spoken(monday)}`);
    expect(status).toBe(200);
    expect(body).toMatchObject({ action: 'done', type: 'class', id: ids.herp, date: monday, perOccurrence: true, summary: expect.stringMatching(/^Marked done: HERP\s9001/) });
    const { data } = await service.from('occurrence_completions').select('id').eq('class_id', ids.herp).eq('occurrence_date', monday);
    expect(data).toHaveLength(1);
  });

  it('"… was canceled on the 7th": a bare day of the month, not a coursework number', async () => {
    const monday = onOrAfter(1, addDays(today, -13));
    const { body } = await post(`herpetology was canceled on ${spoken(monday, false)}`, true);
    expect(body).toMatchObject({ action: 'done', type: 'class', id: ids.herp, date: monday });
  });

  it('"cancel my herpetolgy calss on monday": typos in the class name and "class"', async () => {
    const { status, body } = await post('cancel my herpetolgy calss on monday', true);
    expect(status).toBe(200);
    expect(body).toMatchObject({ action: 'done', type: 'class', id: ids.herp, date: onOrAfter(1), perOccurrence: true });
  });

  it('"cancel/mark as done my design problem 47 geomechanics hw this friday" marks the assignment, and undo restores it', async () => {
    const before = await counts();
    const { status, body } = await post('cancel/mark as done my design problem 47 geomechanics hw this friday');
    expect(status).toBe(200);
    expect(body).toMatchObject({ action: 'done', type: 'coursework', id: ids.designProblem, title: 'Design Problem 47', date: fridayThisWeek, perOccurrence: false });
    expect((await service.from('coursework').select('is_completed').eq('id', ids.designProblem).single()).data).toEqual({ is_completed: true });
    expect(await counts()).toEqual(before); // nothing added
    expect((await post('mark design problem 47 done')).status).toBe(409);
  });

  it('"turned in my geomechanics design problem 47" is not a location', async () => {
    const { body } = await post('turned in my geomechanics design problem 47', true);
    expect(body).toMatchObject({ action: 'done', type: 'coursework', id: ids.designProblem });
  });

  it('"mark herp hw done": a one-word shortening of the class plus the kind', async () => {
    const { status, body } = await post('mark herp hw done', true);
    expect(status).toBe(200);
    expect(body).toMatchObject({ action: 'done', type: 'coursework', id: ids.fieldNotes, title: 'Field Notes 5' });
  });

  it('a different number never matches: "finished field notes 8" is Couldn’t find', async () => {
    const { status, body } = await post('finished field notes 8');
    expect(status).toBe(422);
    expect(body.error).toBe('Couldn’t find Field notes 8 to mark done.');
  });

  it('"cancel my orthodontist appointment" finds the Orthodontist event', async () => {
    const { body } = await post('cancel my orthodontist appointment', true);
    expect(body).toMatchObject({ action: 'done', type: 'event', id: ids.ortho, date: addDays(today, 2) });
  });

  it('"no OOD lecture tomorrow" finds CS 3500 by its acronym, or says it doesn’t meet that day', async () => {
    const tuesday = onOrAfter(2, addDays(today, 1));
    const plan = await planQuickAdd(service, DEV_USER_ID, 'no OOD lecture tomorrow', { now: zonedToUtc(tuesday, '12:00', TZ), rulesOnly: true });
    expect(plan).toMatchObject({ action: 'done', type: 'class', id: CS, date: addDays(tuesday, 1), perOccurrence: true });
    const friday = onOrAfter(5, addDays(today, 1));
    const err = await planQuickAdd(service, DEV_USER_ID, 'no OOD lecture tomorrow', { now: zonedToUtc(friday, '12:00', TZ), rulesOnly: true }).catch((e: HttpError) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({ status: 422, message: expect.stringMatching(/^CS\s3500 doesn’t meet on Sat/) });
  });

  it('reads misspelled class names', async () => {
    const lienar = await post('lienar algebra lecture canceled wednesday', true);
    expect(lienar.body).toMatchObject({ action: 'done', type: 'class', id: LIN_ALG, date: onOrAfter(3) });
    const geo = await post('cancle my geomechanis calss friday', true);
    expect(geo.body).toMatchObject({ action: 'done', type: 'class', id: ids.geo, date: onOrAfter(5) });
  });

  it('"cancel my podiatrist appointment" with no such event: 422 Couldn’t find, nothing written', async () => {
    const before = await counts();
    const { status, body } = await post('cancel my podiatrist appointment');
    expect(status).toBe(422);
    expect(body.error).toBe('Couldn’t find Podiatrist appointment to mark done.');
    expect(await counts()).toEqual(before);
  });

  it('gibberish: 422 unclear, nothing written', async () => {
    const before = await counts();
    for (const text of ['asdf qwer zxcv', 'uh okay so like', 'blorp zing']) {
      const { status, body } = await post(text);
      expect(status, text).toBe(422);
      expect(body.error).toBe(UNCLEAR_MESSAGE);
    }
    expect(await counts()).toEqual(before);
  });

  it('adds still add: "Generate club meeting tomorrow", and weak cues that match nothing ("Skip day party saturday")', async () => {
    expect((await post('Generate club meeting tomorrow', true)).body).toMatchObject({ action: 'add', type: 'event', title: 'Generate club meeting', date: addDays(today, 1) });
    expect((await post('Skip day party saturday', true)).body).toMatchObject({ action: 'add', type: 'event', title: 'Skip day party', date: onOrAfter(6) }); // said on a Saturday: today
    expect((await post('Study session without laptop before lab tomorrow 4pm', true)).body).toMatchObject({ action: 'add', type: 'event' });
  });
});
