import { describe, expect, it } from 'vitest';
import { step, visibleRange } from './range';

describe('calendar ranges', () => {
  it('month view covers whole Sunday-start weeks', () => {
    expect(visibleRange('month', '2026-12-15')).toEqual({ from: '2026-11-29', to: '2027-01-02' });
  });
  it('semester view can open anything in the month around its date', () => {
    expect(visibleRange('semester', '2026-12-15')).toEqual(visibleRange('month', '2026-12-15'));
  });
  it('week view runs Sunday to Saturday', () => {
    expect(visibleRange('week', '2026-12-15')).toEqual({ from: '2026-12-13', to: '2026-12-19' });
  });
  it('steps months across the year boundary', () => {
    expect(step('month', '2026-12-31', 1, '2026-06-10')).toBe('2027-01-01');
    expect(step('month', '2026-01-15', -1, '2026-06-10')).toBe('2025-12-01');
    expect(step('week', '2026-12-15', -1, '2026-06-10')).toBe('2026-12-08');
  });
  it('lands on today when stepping into the current month, from either side', () => {
    expect(step('month', '2026-11-01', 1, '2026-12-26')).toBe('2026-12-26');
    expect(step('month', '2027-01-31', -1, '2026-12-26')).toBe('2026-12-26');
    expect(step('month', '2025-11-01', 1, '2026-12-26')).toBe('2025-12-01');
  });
  it('steps weeks and days by their own length, even next to today', () => {
    expect(step('week', '2026-12-15', 1, '2026-12-26')).toBe('2026-12-22');
    expect(step('day', '2026-12-24', 1, '2026-12-26')).toBe('2026-12-25');
  });
});
