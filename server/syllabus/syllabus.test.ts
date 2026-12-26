import { describe, expect, it, vi } from 'vitest';
import { makePdf, SAMPLE_SYLLABUS } from '../../tests/fixtures/make-pdf.js';
import type { Db } from '../db.js';
import { readFile } from '../files.js';
import { processSyllabus } from './syllabus.js';

vi.mock('../files.js');

describe('a syllabus upload whose profile read fails', () => {
  it('throws instead of filing its dates in New York', async () => {
    const cls = { data: { id: 'c1', name: 'PHYS 1151', start_date: '2027-01-07', end_date: '2027-04-30' }, error: null };
    const failed = { data: null, error: new Error('profile read failed') };
    const query = (row: object) => { const q = { select: () => q, eq: () => q, single: async () => row }; return q; };
    const db = { from: (t: string) => query(t === 'profiles' ? failed : cls) } as unknown as Db;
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
    vi.mocked(readFile).mockResolvedValue(makePdf(SAMPLE_SYLLABUS));
    await expect(processSyllabus({ from } as unknown as Db, 'u1', 'c1', 'u1/c1/s.pdf')).rejects.toThrow('read failed');
    expect(written).toEqual([]);
  });
});
