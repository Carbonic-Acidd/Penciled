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
