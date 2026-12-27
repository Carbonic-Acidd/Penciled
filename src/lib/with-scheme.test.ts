import { expect, test } from 'vitest';
import { withScheme } from './with-scheme';

test('adds https:// only when the link has no scheme', () => {
  expect(withScheme('zoom.us/j/123')).toBe('https://zoom.us/j/123');
  expect(withScheme('localhost:3000/x')).toBe('https://localhost:3000/x');
  expect(withScheme('https://a.b/c')).toBe('https://a.b/c');
  expect(withScheme('HTTP://a.b')).toBe('HTTP://a.b');
  expect(withScheme('mailto:me@x.edu')).toBe('mailto:me@x.edu');
  expect(withScheme('')).toBe('');
});
