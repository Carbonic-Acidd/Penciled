import { beforeEach, describe, expect, it, vi } from 'vitest';
import { geminiJson } from '../gemini.js';
import { parseGemini } from './parse-gemini.js';

vi.mock('../gemini.js', () => ({ geminiJson: vi.fn() }));
const mocked = vi.mocked(geminiJson);

const now = new Date('2026-12-15T15:00:00Z');
const classes = [{ id: 'c1', name: 'Differential Equations and Linear Algebra' }];
const reply = { intent: 'add', title: 'Diff eq test', kind: 'exam', date: '2026-12-18', time: null, durationMinutes: null, location: null };

describe('parseGemini', () => {
  beforeEach(() => mocked.mockReset());

  it('keeps an offered classId and drops any other', async () => {
    mocked.mockResolvedValueOnce({ ...reply, classId: 'c1' });
    expect(await parseGemini('diff eq test friday', now, 'America/New_York', [], classes)).toMatchObject({ classId: 'c1' });
    mocked.mockResolvedValueOnce({ ...reply, classId: 'someone-elses' });
    expect(await parseGemini('diff eq test friday', now, 'America/New_York', [], classes)).toMatchObject({ classId: null });
  });

  it('answers a color by name and returns its hex; a name not offered is no color', async () => {
    const colors = [
      { source: 'saved' as const, name: 'Exercise', hex: '#16A34A' },
      { source: 'event' as const, name: 'Barkada practice', hex: '#ea580c' },
    ];
    mocked.mockResolvedValueOnce({ ...reply, kind: 'event', title: 'Rock climbing', color: 'Exercise' });
    expect(await parseGemini('rock climbing friday', now, 'America/New_York', colors)).toMatchObject({ color: '#16a34a' });
    mocked.mockResolvedValueOnce({ ...reply, kind: 'event', title: 'Rock climbing', color: '#16a34a' });
    expect(await parseGemini('rock climbing friday', now, 'America/New_York', colors)).toMatchObject({ color: null });
    const schema = mocked.mock.calls[0][1] as { properties: Record<string, { enum?: string[] }>; required: string[] };
    expect(schema.properties.color.enum).toEqual(['Exercise', 'Barkada practice']);
    expect(schema.required).toContain('color');
  });

  it('asks for saved colors by meaning, ahead of past events', async () => {
    mocked.mockResolvedValue(reply);
    await parseGemini('x', now, 'America/New_York', [
      { source: 'saved', name: 'Parties', hex: '#9333ea' },
      { source: 'saved', name: 'Exercise', hex: '#16a34a' },
      { source: 'event', name: 'Barkada practice', hex: '#ea580c' },
    ]);
    const prompt = mocked.mock.calls[0][0] as string;
    expect(prompt).toContain('pick it by meaning');
    expect(prompt).toMatch(/"rock climbing", "dance practice".*→ "Exercise"/s);
    expect(prompt).toMatch(/"house party".*→ "Parties"/s);
    expect(prompt).toMatch(/place goes only in location, never also in the title/);
    expect(prompt.indexOf('- Exercise')).toBeLessThan(prompt.indexOf('- Barkada practice'));
    expect(prompt).toContain('Prefer a fitting saved color over a past event');
  });

  it('returns null when intent is missing, so the rule parser takes over', async () => {
    mocked.mockResolvedValueOnce({ ...reply, intent: undefined });
    expect(await parseGemini('diff eq test friday', now, 'America/New_York')).toBeNull();
  });

  it('asks for classId only when classes are given', async () => {
    mocked.mockResolvedValue(reply);
    await parseGemini('x', now, 'America/New_York', [], classes);
    await parseGemini('x', now, 'America/New_York');
    const [withClasses, without] = mocked.mock.calls.map((c) => c[1] as { properties: Record<string, { enum?: string[] }>; required: string[] });
    expect(withClasses.properties.classId.enum).toEqual(['c1']);
    expect(withClasses.required).toContain('classId');
    expect(without.properties.classId).toBeUndefined();
  });
});

describe('parseGemini prompt', () => {
  beforeEach(() => mocked.mockReset());
  it('spells out cancel/done phrasings, typos and past dates, and never "unclear" for them', async () => {
    mocked.mockResolvedValueOnce({ ...reply, intent: 'done' });
    await parseGemini('cancle my differnetial equations calss december 7th', now, 'America/New_York', [], classes);
    const prompt = mocked.mock.calls[0][0] as string;
    expect(prompt).toMatch(/cancel, skip, mark done\/complete, check off/);
    expect(prompt).toMatch(/ALWAYS "done", never "unclear"/);
    expect(prompt).toMatch(/"december 7th" in mid-December is the one just gone/);
    expect(prompt).toMatch(/"differnetial equations" → Differential Equations/);
  });
});

describe('parseGemini with several requests', () => {
  beforeEach(() => mocked.mockReset());
  const done = { ...reply, intent: 'done', title: 'Diff eq class', kind: 'event', date: '2026-12-21' };
  const colors = [{ source: 'saved' as const, name: 'Exercise', hex: '#16A34A' }];
  const parse = (text: string) => parseGemini(text, now, 'America/New_York', colors, classes);

  it('validates each item in more like the first', async () => {
    mocked.mockResolvedValueOnce({ ...done, classId: 'c1', more: [{ ...reply, classId: 'someone-elses', color: 'Exercise' }, { ...done, classId: 'c1', color: 'nope' }] });
    const result = await parse('cancel diff eq monday and add gym and drop it');
    expect(result?.more).toMatchObject([{ classId: null, color: '#16a34a' }, { classId: 'c1', color: null }]);
  });

  it('returns an empty more when Gemini sends none', async () => {
    mocked.mockResolvedValueOnce(reply);
    expect((await parse('diff eq test friday'))?.more).toEqual([]);
  });

  it('rejects the whole reply for a bad item or more than four extras', async () => {
    mocked.mockResolvedValueOnce({ ...done, more: [{ ...done, kind: 'party' }] });
    expect(await parse('x')).toBeNull();
    mocked.mockResolvedValueOnce({ ...done, more: Array(5).fill(done) });
    expect(await parse('x')).toBeNull();
  });

  it('keeps said only when every word of it was typed', async () => {
    mocked.mockResolvedValueOnce({ ...done, said: 'Cancle diff eq, Monday', more: [{ ...done, said: 'cancel diff eq monday' }] });
    const result = await parse('cancle diff eq monday');
    expect(result?.said).toBe('Cancle diff eq, Monday');
    expect(result?.more[0]).not.toHaveProperty('said');
  });

  it('keeps until only when it is on or after date', async () => {
    mocked.mockResolvedValueOnce({ ...done, until: '2026-12-23', every: true, more: [{ ...done, until: '2026-12-20' }, { ...done, date: null, until: '2026-12-23' }] });
    const result = await parse('cancel every diff eq next week');
    expect(result).toMatchObject({ until: '2026-12-23', every: true });
    expect(result?.more[0]).not.toHaveProperty('until');
    expect(result?.more[1]).not.toHaveProperty('until');
  });

  it('asks for said, until, every and up to four more items', async () => {
    mocked.mockResolvedValueOnce(reply);
    await parse('x');
    const schema = mocked.mock.calls[0][1] as {
      properties: Record<string, { maxItems?: number; items?: { properties: object; required: string[] } }>;
      required: string[];
    };
    expect(schema.required).toEqual(expect.arrayContaining(['said', 'until', 'every', 'more']));
    expect(schema.properties.more.maxItems).toBe(4);
    expect(schema.properties.more.items?.required).toEqual(expect.arrayContaining(['said', 'until', 'every', 'classId', 'color']));
    expect(schema.properties.more.items?.properties).not.toHaveProperty('more');
  });

  it('explains several requests, spans, slang and dictation, with a worked example', async () => {
    mocked.mockResolvedValueOnce(reply);
    await parse('x');
    const prompt = mocked.mock.calls[0][0] as string;
    expect(prompt).toContain('one entry for each distinct thing asked');
    expect(prompt).toContain('ONE entry with date = its first day and until = its last');
    expect(prompt).toContain('slang');
    expect(prompt).toContain('"can sell my class" means "cancel my class"');
    expect(prompt).toContain('"cancle all my diff eq clases for the week of the 17th" → one entry');
  });
});
