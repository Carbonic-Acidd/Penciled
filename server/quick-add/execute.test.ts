import { describe, expect, it } from 'vitest';
import type { QuickAddAddPlan } from '../../shared/quick-add.js';
import type { Db } from '../supabase.js';
import type { Snapshot } from './context.js';
import { execute, PartialWriteError } from './execute.js';

function downDb(): Db {
  const answer = { data: null, error: { message: 'database down' } };
  const query: object = new Proxy({}, { get: (_, key) => (key === 'then' ? (done: (a: typeof answer) => void) => done(answer) : () => query) });
  return { from: () => query } as unknown as Db;
}

const plan: QuickAddAddPlan = {
  action: 'add', type: 'event', title: 'Lab', kind: 'event', date: '2027-01-04', time: '15:00', startsAt: '2027-01-04T20:00:00.000Z',
  durationMinutes: 60, location: null, color: null, class: null, filled: [], summary: 'Lab',
};

describe('execute', () => {
  it('says so when a failed write couldn’t be taken back, so its request id is never run again', async () => {
    await expect(execute(downDb(), 'user', [plan], {} as Snapshot)).rejects.toBeInstanceOf(PartialWriteError);
  });
});
