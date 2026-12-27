import { describe, expect, it } from 'vitest';
import { resolveTheme, themeChoice } from './theme';

describe('resolveTheme', () => {
  it.each([
    ['light', false, 'light'],
    ['light', true, 'light'],
    ['dark', false, 'dark'],
    ['dark', true, 'dark'],
    ['auto', false, 'light'],
    ['auto', true, 'dark'],
  ] as const)('%s on a device with dark %s shows %s', (choice, deviceDark, shown) => {
    expect(resolveTheme(choice, deviceDark)).toBe(shown);
  });
});

describe('themeChoice', () => {
  it('keeps the three choices and reads anything else as light', () => {
    expect(['light', 'dark', 'auto', 'sepia', null].map(themeChoice)).toEqual(['light', 'dark', 'auto', 'light', 'light']);
  });
});
