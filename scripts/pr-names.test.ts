import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs script, no type declarations
import { nameProblems } from './pr-names.mjs';

const ok = { branch: 'feat/quick-add-undo-and-retry', title: 'feat(quick-add): undo from the push, no double adds on retry' };

describe('nameProblems', () => {
  it('passes names that follow CLAUDE.md', () => {
    expect(nameProblems(ok)).toEqual([]);
    expect(nameProblems({ branch: 'fix/calendar-late-work', title: 'fix(calendar): keep 11:59pm work on its day' })).toEqual([]);
  });

  it('flags the random branch names cloud sessions start on', () => {
    expect(nameProblems({ ...ok, branch: 'claude/relaxed-fermi-ye9qko' })).toEqual([expect.stringContaining('Branch "claude/relaxed-fermi-ye9qko"')]);
  });

  it('flags branches with an unknown type, capitals, or more than 5 words', () => {
    for (const branch of ['feature/quick-add', 'feat/Quick-add', 'feat/one-two-three-four-five-six', 'feat/quick_add']) {
      expect(nameProblems({ ...ok, branch })).toHaveLength(1);
    }
  });

  it('flags titles off the pattern, with capitals, too long, or vague', () => {
    expect(nameProblems({ ...ok, title: 'Undo from the push' })).toEqual([expect.stringContaining('<type>(<area>)')]);
    expect(nameProblems({ ...ok, title: 'feat(quick-add): Undo from the push' })).toEqual([expect.stringContaining('lowercase')]);
    expect(nameProblems({ ...ok, title: `feat(quick-add): ${'a'.repeat(50)}` })).toEqual([expect.stringContaining('60')]);
    expect(nameProblems({ ...ok, title: 'chore(ui): misc fixes' })).toEqual([expect.stringContaining('"misc"')]);
  });
});
