import { describe, expect, it } from 'vitest';
import { isTestSentence } from './quick-add.js';

describe('isTestSentence', () => {
  it('takes the Shortcut check however dictation writes it', () => {
    for (const text of ['test', 'Test.', 'testing', 'Testing!', 'test Penciled', 'add test', '  TEST  ']) expect(isTestSentence(text), text).toBe(true);
  });
  it('leaves real sentences alone', () => {
    for (const text of ['test friday', 'diff eq test', 'statics test Monday 2pm', 'testing center hours', 'contest']) expect(isTestSentence(text), text).toBe(false);
  });
});
