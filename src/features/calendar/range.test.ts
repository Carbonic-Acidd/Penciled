import { describe, expect, it } from 'vitest';
import { step, visibleRange } from './range';

describe('calendar ranges', () => {
  it('month view covers whole Sunday-start weeks', () => {
    expect(visibleRange('month', '2026-12-15')).toEqual({ from: '2026-11-29', to: '2027-01-02' });
  });
  it('week view runs Sunday to Saturday', () => {
    expect(visibleRange('week', '2026-12-15')).toEqual({ from: '2026-12-13', to: '2026-12-19' });
  });
  it('steps months across the year boundary', () => {
    expect(step('month', '2026-12-31', 1)).toBe('2027-01-01');
    expect(step('month', '2026-01-15', -1)).toBe('2025-12-01');
    expect(step('week', '2026-12-15', -1)).toBe('2026-12-08');
  });
});
