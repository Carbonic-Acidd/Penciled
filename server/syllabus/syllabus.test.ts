import { describe, expect, it } from 'vitest';
import { makePdf, SAMPLE_SYLLABUS } from '../../tests/fixtures/make-pdf.js';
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

describe('a syllabus upload whose profile read fails', () => {
  it('throws instead of filing its dates in New York', async () => {
    const cls = { data: { id: 'c1', name: 'PHYS 1151', start_date: '2027-01-07', end_date: '2027-04-30' }, error: null };
    const failed = { data: null, error: new Error('profile read failed') };
    const query = (row: object) => { const q = { select: () => q, eq: () => q, single: async () => row }; return q; };
    const download = async () => ({ data: new Blob([new Uint8Array(10)], { type: 'application/pdf' }), error: null });
    const db = { from: (t: string) => query(t === 'profiles' ? failed : cls), storage: { from: () => ({ download }) } } as unknown as Db;
    await expect(processSyllabus(db, 'u1', 'c1', 'u1/c1/s.pdf')).rejects.toThrow('profile read failed');
  });
});

describe('a syllabus upload whose read of earlier items fails', () => {
  it.each(['review_items', 'coursework', 'class_patterns'])('stops at %s instead of queueing everything again', async (broken) => {
    const rows: Record<string, object> = { classes: { id: 'c1', name: 'PHYS 1151', start_date: '2027-01-07', end_date: '2027-04-30' }, profiles: { timezone: 'America/New_York' } };
    const written: unknown[] = [];
    const from = (table: string) => {
      const answer = table === broken ? { data: null, error: new Error('read failed') } : { data: rows[table] ?? [], error: null };
      const query: object = new Proxy({}, {
        get: (_, key) => key === 'then' ? (done: (r: object) => void) => done(answer) : key === 'insert' || key === 'upsert' ? (r: unknown) => (written.push(r), Promise.resolve({ error: null })) : () => query,
      });
      return query;
    };
    const file = new Blob([makePdf(SAMPLE_SYLLABUS) as BlobPart], { type: 'application/pdf' });
    const db = { from, storage: { from: () => ({ download: async () => ({ data: file, error: null }) }) } } as unknown as Db;
    await expect(processSyllabus(db, 'u1', 'c1', 'u1/c1/s.pdf')).rejects.toThrow('read failed');
    expect(written).toEqual([]);
  });
});
