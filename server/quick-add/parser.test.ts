import { describe, expect, it } from 'vitest';
import { parseRequests } from './parser.js';

const now = new Date('2026-12-15T15:00:00Z');
const tz = 'America/New_York';
const classes = [{ id: 's', name: 'Statics' }, { id: 'd', name: 'Differential Equations and Linear Algebra' }];
const read = (text: string, options?: { geminiFailed?: boolean }) => parseRequests(text, now, tz, classes, options);

describe('parseRequests', () => {
  it('reads one rule request with the same object for parsed and rule', () => {
    const requests = read('Dentist friday 3pm');
    expect(requests).toMatchObject([{ said: 'Dentist friday 3pm', parsed: { intent: 'add', date: '2026-12-18', time: '15:00' } }]);
    expect(requests[0].parsed).toBe(requests[0].rule);
  });

  it('splits several requests', () => {
    expect(read('cancel statics monday and add dentist friday 3pm').map((r) => r.parsed.intent)).toEqual(['done', 'add']);
  });

  it('keeps an add with no day or time when Gemini was never asked', () => {
    expect(read('asdf blorp the uh')[0].parsed.intent).toBe('add');
  });

  it('refuses an add with no day or time after Gemini failed, since the rules cannot spot gibberish', () => {
    expect(read('asdf blorp the uh', { geminiFailed: true })).toMatchObject([{ parsed: { intent: 'unclear' }, rule: { intent: 'add' } }]);
    expect(read('Dentist friday 3pm', { geminiFailed: true })[0].parsed.intent).toBe('add');
    expect(read('cancel statics monday and add dentist friday 3pm', { geminiFailed: true }).map((r) => r.parsed.intent)).toEqual(['done', 'add']);
  });
});
