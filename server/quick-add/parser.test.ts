import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseQuickAdd } from './parser.js';

vi.mock('../gemini.js', () => ({ geminiEnabled: () => true, geminiJson: async () => null }));

const now = new Date('2026-12-15T15:00:00Z');

describe('parseQuickAdd when Gemini fails', () => {
  afterEach(() => vi.restoreAllMocks());

  it('refuses a sentence with no day or time, since the rules cannot spot gibberish', async () => {
    expect((await parseQuickAdd('asdf blorp the uh', now, 'America/New_York')).intent).toBe('unclear');
  });

  it('still adds a sentence with a day', async () => {
    expect(await parseQuickAdd('Dentist friday 3pm', now, 'America/New_York')).toMatchObject({ intent: 'add', date: '2026-12-18', time: '15:00' });
  });
});
