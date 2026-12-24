import { describe, expect, it } from 'vitest';
import type { Db } from '../supabase.js';
import { draftClass } from './class-draft.js';
import { processSyllabus } from './syllabus.js';

function storedFile(bytes: number): Db {
  const row = { data: { id: 'c1', name: 'PHYS 1151', start_date: '2027-01-07', end_date: '2027-04-30', timezone: 'America/New_York' } };
  const query = { select: () => query, eq: () => query, single: async () => row };
  const data = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
  return { from: () => query, storage: { from: () => ({ download: async () => ({ data, error: null }) }) } } as unknown as Db;
}

describe('a stored syllabus over 10 MB', () => {
  const big = 10 * 1024 * 1024 + 1;

  it('is refused before it is read into the review list', async () => {
    await expect(processSyllabus(storedFile(big), 'u1', 'c1', 'u1/c1/big.pdf')).rejects.toMatchObject({ status: 413 });
  });

  it('is refused before it is read into a class draft', async () => {
    await expect(draftClass(storedFile(big), 'u1', 'u1/drafts/d1/big.pdf', 's1')).rejects.toMatchObject({ status: 413 });
  });
});
