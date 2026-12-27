import { describe, expect, it } from 'vitest';
import type { Queued } from '../../lib/outbox';
import { typedWhen, waitingRows } from './use-waiting-adds';

const add = (id: string, typedAt: string): Queued => ({ id, owner: 'user-a', text: id, typedAt });
const first = add('first', '2026-12-18T15:00:00Z');
const second = add('second', '2026-12-18T15:01:00Z');
const third = add('third', '2026-12-18T15:02:00Z');

describe('the waiting list', () => {
  it('shows each add in typed order with its state, a removed one still in its place', () => {
    const rows = waitingRows({ waiting: [first, third], removed: [second], sendingId: 'first', editing: { id: 'third', draft: 'third one' } });
    expect(rows).toEqual([{ kind: 'sending', add: first }, { kind: 'removed', add: second }, { kind: 'editing', add: third, draft: 'third one' }]);
  });

  it('says the time an add was typed, with its day unless that is today for the user', () => {
    const lateEvening = add('x', '2026-12-19T03:30:00Z');
    expect(typedWhen(lateEvening, 'America/New_York', new Date('2026-12-19T04:30:00Z'))).toBe('Typed 10:30pm');
    expect(typedWhen(lateEvening, 'America/New_York', new Date('2026-12-19T15:00:00Z'))).toBe('Typed Fri, Dec 18, 10:30pm');
  });
});
