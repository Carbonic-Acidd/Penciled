import { describe, expect, it } from 'vitest';
import { formatPercent, gradeSummary, needed, parseScore, readWeights, weightsFrom } from './grades.js';

const weights = { assignment: 40, quiz: 10, exam: 50, project: 0 };
const item = (kind: string, score: number | null = null) => ({ kind, score });

describe('gradeSummary', () => {
  it('averages the scored items of a kind, then weighs the kinds that have a score', () => {
    const { soFar } = gradeSummary(weights, [item('assignment', 80), item('assignment', 100), item('assignment'), item('exam', 70)]);
    expect(soFar).toBeCloseTo((40 * 90 + 50 * 70) / 90, 9);
  });

  it('has no grade so far without a score in a weighted kind', () => {
    expect(gradeSummary(weights, [item('assignment'), item('project', 100)]).soFar).toBeNull();
    expect(gradeSummary(weights, []).soFar).toBeNull();
  });

  it('splits a kind’s weight across all its items and leaves an empty kind wholly unscored', () => {
    const { earned, left } = gradeSummary(weights, [item('assignment', 90), item('assignment'), item('exam')]);
    expect(earned).toBeCloseTo(18, 9);
    expect(left).toBeCloseTo(20 + 50 + 10, 9);
  });

  it('leaves nothing once every weighted item is scored', () => {
    const { earned, left, soFar } = gradeSummary(weights, [item('assignment', 90), item('quiz', 80), item('exam', 95), item('project')]);
    expect(left).toBe(0);
    expect(earned).toBeCloseTo(91.5, 9);
    expect(soFar).toBeCloseTo(91.5, 9);
  });
});

describe('needed', () => {
  const half = [item('assignment', 90), item('quiz', 90), item('exam')];

  it('says what the unscored work has to average', () => {
    expect(needed(half, weights, 90, false)).toEqual({ kind: 'needs', percent: 90 });
  });

  it('allows for float error at exactly 100', () => {
    const thirds = { assignment: 33.3, quiz: 33.3, exam: 33.4, project: 0 };
    const items = [item('assignment', 100), item('quiz', 100), item('exam')];
    expect(needed(items, thirds, 100, false)).toEqual({ kind: 'needs', percent: 100 });
  });

  it('is out of reach above 100', () => {
    const low = [item('assignment', 70), item('quiz', 70), item('exam')];
    expect(needed(low, weights, 90, false)).toEqual({ kind: 'beyond', percent: 110 });
  });

  it('is secured when zeros would still reach the goal', () => {
    expect(needed([item('assignment', 100), item('quiz', 100), item('exam')], weights, 50, false)).toEqual({ kind: 'secured' });
  });

  it('treats weights a rounding short of 100 as the whole grade', () => {
    const thirds = { assignment: 33.333, quiz: 33.333, exam: 33.333, project: 0 };
    const full = [item('assignment', 100), item('quiz', 100), item('exam', 100)];
    expect(needed(full, thirds, 90, true)).toEqual({ kind: 'final', grade: expect.closeTo(100, 9) });
    expect(needed([...full.slice(0, 2), item('exam')], thirds, 100, false)).toEqual({ kind: 'needs', percent: 100 });
  });

  it('calls nothing left a final grade only once the class has ended', () => {
    const done = [item('assignment', 90), item('quiz', 90), item('exam', 90)];
    expect(needed(done, weights, 90, false)).toEqual({ kind: 'complete' });
    expect(needed(done, weights, 90, true)).toEqual({ kind: 'final', grade: 90 });
  });

  it('gives the final grade when nothing is left, extra credit included', () => {
    const done = [item('assignment', 110), item('quiz', 100), item('exam', 100)];
    expect(needed(done, weights, 90, true)).toEqual({ kind: 'final', grade: 104 });
  });
});

describe('formatPercent', () => {
  it('shows at most one decimal', () => {
    expect(formatPercent(91.3333)).toBe('91.3%');
    expect(formatPercent(90)).toBe('90%');
  });

  it('rounds a needed score up, so meeting it is always enough', () => {
    expect(formatPercent(88.64, 'up')).toBe('88.7%');
    expect(formatPercent(100.04, 'up')).toBe('100.1%');
    expect(formatPercent(90.00000000001, 'up')).toBe('90%');
  });
});

describe('parseScore', () => {
  it.each([['', null], ['  ', null], ['92', 92], ['88.5', 88.5], ['88,5', 88.5], ['104%', 104], ['0', 0], ['200', 200], ['.5', 0.5], ['91.67', 91.67], ['91,67', 91.67], ['91.', 91], ['91,', 91], ['.25', 0.25]])('reads %j', (text, score) => {
    expect(parseScore(text)).toEqual({ ok: true, score });
  });

  it.each(['201', '-1', '88.555', '200.01', '18/20', 'A', '1e2', '.'])('refuses %j', (text) => {
    expect(parseScore(text)).toEqual({ ok: false });
  });
});

describe('weightsFrom', () => {
  const fields = (assignment = '', quiz = '', exam = '', project = '') => ({ assignment, quiz, exam, project });

  it('counts a blank kind as zero', () => {
    expect(weightsFrom(fields('40', '', '60'))).toEqual({ ok: true, weights: { assignment: 40, quiz: 0, exam: 60, project: 0 } });
    expect(weightsFrom(fields('33.3', '33.3', '33.4'))).toMatchObject({ ok: true });
  });

  it.each([['33.333', '33.333', '33.333'], ['33.33', '33.33', '33.33'], ['50', '50.05', '']])('takes a total within rounding of 100: %j %j %j', (a, b, c) => {
    const read = weightsFrom(fields(a, b, c));
    expect(read).toMatchObject({ ok: true });
    expect(read.ok && readWeights(read.weights)).not.toBeNull();
  });

  it('turns tracking off when everything is cleared', () => {
    expect(weightsFrom(fields())).toEqual({ ok: true, weights: null });
    expect(weightsFrom(fields('0', '0'))).toEqual({ ok: true, weights: null });
  });

  it('asks for a total of 100', () => {
    expect(weightsFrom(fields('40', '50'))).toEqual({ ok: false, error: 'These add up to 90. They need to reach 100.' });
    expect(weightsFrom(fields('33.3', '33.3', '33.3'))).toEqual({ ok: false, error: 'These add up to 99.9. They need to reach 100.' });
    expect(weightsFrom(fields('40', '60.06'))).toEqual({ ok: false, error: 'These add up to 100.06. They need to reach 100.' });
  });

  it('refuses what isn’t a percent', () => {
    expect(weightsFrom(fields('-10', '110'))).toEqual({ ok: false, error: 'Use numbers from 0 to 100.' });
    expect(weightsFrom(fields('all'))).toEqual({ ok: false, error: 'Use numbers from 0 to 100.' });
  });
});

describe('readWeights', () => {
  it('reads stored weights, a missing kind as zero', () => {
    expect(readWeights({ assignment: 40, exam: 60 })).toEqual({ assignment: 40, quiz: 0, exam: 60, project: 0 });
  });

  it.each([null, undefined, {}, [], 'x', { assignment: '100' }, { assignment: 90 }, { assignment: 150, quiz: -50 }])('treats %j as not tracking', (stored) => {
    expect(readWeights(stored)).toBeNull();
  });
});
