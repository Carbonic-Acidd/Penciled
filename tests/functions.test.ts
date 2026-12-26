import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';

const HOBBY_LIMIT = 12;

it('stays within the functions a free Vercel deploy may have', () => {
  const functions = readdirSync('api', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  expect(functions.length).toBeLessThanOrEqual(HOBBY_LIMIT);
});
