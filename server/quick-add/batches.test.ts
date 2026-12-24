import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLAIM_STALE_MS } from './batches.js';

describe('quick add request claims', () => {
  it('count as stale only after Vercel has stopped the request that made them', () => {
    const { functions } = JSON.parse(readFileSync('vercel.json', 'utf8'));
    expect(CLAIM_STALE_MS).toBeGreaterThan(functions['api/quick-add.ts'].maxDuration * 1000);
  });
});
