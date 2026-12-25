import { describe, expect, it } from 'vitest';
import { doneOnApprove } from './coursework.js';

const now = new Date('2027-02-01T12:00:00Z');
const past = '2027-01-12T04:59:00Z';
const future = '2027-02-12T18:35:00Z';

describe('doneOnApprove', () => {
  it('marks past-due work done when nobody said otherwise', () => {
    expect(doneOnApprove({ due_at: past }, now)).toBe(true);
    expect(doneOnApprove({ due_at: future }, now)).toBe(false);
  });

  it('keeps what the user (or Canvas) set', () => {
    expect(doneOnApprove({ due_at: past, is_completed: false }, now)).toBe(false);
    expect(doneOnApprove({ due_at: future, is_completed: true }, now)).toBe(true);
  });
});
