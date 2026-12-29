import { describe, expect, it } from 'vitest';
import { asSentence } from './highlighted';

describe('asSentence', () => {
  it('leaves bullets, numbers and checkboxes out', () => {
    for (const mark of ['', '- ', '  * ', '• ', '2. ', '☐\u2002', '☒ ']) expect(asSentence(`${mark}dentist thu 3pm `)).toBe('dentist thu 3pm');
    expect(asSentence('10.30 standup')).toBe('10.30 standup');
  });

  it('reads each highlighted line as its own request', () => {
    expect(asSentence('- dentist thu 3pm\n\n- lab fri 5pm\n')).toBe('dentist thu 3pm; lab fri 5pm');
  });

  it('has nothing to send for blanks or a lone bullet', () => {
    for (const text of ['', '  \n', '- \n• ']) expect(asSentence(text)).toBe('');
  });
});
