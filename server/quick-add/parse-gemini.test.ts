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
