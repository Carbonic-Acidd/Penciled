import { describe, expect, it } from 'vitest';
import { drawnKey, spokenKey } from './key-names';

describe('key names', () => {
  it.each([
    ['M', 'M', 'M'],
    ['/', '/', 'slash'],
    ['?', '?', 'question mark'],
    ['ArrowLeft', '←', 'left arrow'],
    ['ArrowRight', '→', 'right arrow'],
    ['Control+Z', 'Ctrl Z', 'Control Z'],
    ['Meta+Z', '⌘ Z', 'Command Z'],
  ])('%s is drawn %s and read out as %s', (shortcut, drawn, spoken) => {
    expect(drawnKey(shortcut)).toBe(drawn);
    expect(spokenKey(shortcut)).toBe(spoken);
  });
});
