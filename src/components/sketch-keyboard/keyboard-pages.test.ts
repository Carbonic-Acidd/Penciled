import { expect, it } from 'vitest';
import { PAGES } from './keyboard-pages';

const keys = Object.values(PAGES).flat().join('');

it('has a key for every character a link can hold', () => {
  const ascii = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i));
  expect(ascii.filter((c) => !keys.includes(c.toLowerCase()))).toEqual([]);
});

it('never puts the same key twice on one page', () => {
  for (const rows of Object.values(PAGES)) expect([...new Set(rows.join(''))].join('')).toBe(rows.join(''));
});
