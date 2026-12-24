import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { geminiEnabled, geminiJson } from '../gemini.js';
import { parseQuickAdd, parseRequests } from './parser.js';
import { readRule } from './span.js';

vi.mock('../gemini.js', () => ({ geminiEnabled: vi.fn(() => true), geminiJson: vi.fn(async () => null) }));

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

describe('parseRequests', () => {
  const tz = 'America/New_York';
  const classes = [{ id: 's', name: 'Statics' }, { id: 'd', name: 'Differential Equations and Linear Algebra' }];
  const item = { intent: 'done', title: 'Diff eq class', kind: 'event', date: '2026-12-21', time: null, durationMinutes: null, location: null };
  const read = (text: string, opts?: { rulesOnly?: boolean }) => parseRequests(text, now, tz, [], classes, opts);

  beforeEach(() => {
    vi.mocked(geminiEnabled).mockReturnValue(true);
    vi.mocked(geminiJson).mockReset().mockResolvedValue(null);
  });

  it('uses one object for parsed and rule when the rules are the parser, without calling Gemini', async () => {
    const preview = await read('Dentist friday 3pm', { rulesOnly: true });
    vi.mocked(geminiEnabled).mockReturnValue(false);
    const noKey = await read('Dentist friday 3pm');
    for (const requests of [preview, noKey]) {
      expect(requests).toHaveLength(1);
      expect(requests[0].said).toBe('Dentist friday 3pm');
      expect(requests[0].parsed).toBe(requests[0].rule);
    }
    expect(geminiJson).not.toHaveBeenCalled();
  });

  it('keeps the whole text as said for one Gemini item', async () => {
    vi.mocked(geminiJson).mockResolvedValue({ ...item, said: 'diff eq', more: [] });
    const requests = await read('cancel diff eq monday');
    expect(requests).toMatchObject([{ said: 'cancel diff eq monday', parsed: { intent: 'done', date: '2026-12-21' } }]);
  });

  it('gives each of two Gemini items its own words and rule reading, with one call', async () => {
    vi.mocked(geminiJson).mockResolvedValue({
      ...item,
      said: 'cancel diff eq monday',
      more: [{ ...item, intent: 'add', title: 'Dentist', date: '2026-12-22', time: '15:00', said: 'add dentist tue 3pm' }],
    });
    const requests = await read('cancel diff eq monday and add dentist tue 3pm');
    expect(requests.map((r) => r.said)).toEqual(['cancel diff eq monday', 'add dentist tue 3pm']);
    for (const r of requests) expect(r.rule).toEqual(readRule(r.said, now, tz));
    expect(geminiJson).toHaveBeenCalledTimes(1);
  });

  it('takes the span the rules read over the date math Gemini did, for a done request', async () => {
    const text = 'cancle all my diff eq clases for the week of the 17th';
    vi.mocked(geminiJson).mockResolvedValue({ ...item, date: '2026-12-17', until: null, every: false, more: [] });
    const [request] = await read(text);
    const rule = readRule(text, now, tz);
    expect(rule.until).toBeDefined();
    expect(request.parsed).toMatchObject({ date: rule.date, until: rule.until, every: true });
  });

  it('drops an unclear item when another is usable', async () => {
    vi.mocked(geminiJson).mockResolvedValue({ ...item, said: 'cancel diff eq monday', more: [{ ...item, intent: 'unclear', title: 'um', said: 'um' }] });
    expect((await read('cancel diff eq monday um')).map((r) => r.parsed.intent)).toEqual(['done']);
  });

  it('falls back to the rules when Gemini calls a done sentence naming a class unclear', async () => {
    vi.mocked(geminiJson).mockResolvedValue({ ...item, intent: 'unclear', more: [] });
    const requests = await read('cancle my statcs calss');
    expect(requests).toMatchObject([{ said: 'cancle my statcs calss', parsed: { intent: 'done' } }]);
    expect(requests[0].parsed).toBe(requests[0].rule);
  });

  it('stays unclear when Gemini says so and no class is named', async () => {
    vi.mocked(geminiJson).mockResolvedValue({ ...item, intent: 'unclear', title: 'blorp', more: [] });
    expect(await read('asdf blorp the uh')).toMatchObject([{ parsed: { intent: 'unclear', title: 'blorp' } }]);
  });

  it('guards each rule request when Gemini fails: an add with no day or time is unclear', async () => {
    const [vague] = await read('asdf blorp the uh');
    expect(vague).toMatchObject({ parsed: { intent: 'unclear' }, rule: { intent: 'add' } });
    const requests = await read('cancel statics monday and add dentist friday 3pm');
    expect(requests.map((r) => r.parsed.intent)).toEqual(['done', 'add']);
  });
});
