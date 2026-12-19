import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
const num = (re: RegExp) => Number(css.match(re)?.[1]);
const dashes = (selector: string) => css.match(new RegExp(`${selector} \\{[^}]*stroke-dasharray: ([\\d.]+) ([\\d.]+)`))!.slice(1).map(Number);

// WebKit (iPhone) draws a round cap for a zero-length dash, so a hidden stroke whose offset sat on a dash's edge left a dot.
// A hidden path covers pattern positions offset..offset + length: all of it must be strictly inside the gap.
function expectHidden([dash, gap]: number[], offset: number, length: number) {
  expect(Math.abs(offset)).toBeGreaterThan(dash);
  expect(Math.abs(offset) + length).toBeLessThan(dash + gap);
}

describe('hidden pencil strokes leave no dot on iOS', () => {
  it('inbox check mark', () => {
    const d = dashes('\\.inbox-check \\.mark');
    expectHidden(d, num(/@keyframes inbox-tick \{ from \{ stroke-dashoffset: ([\d.]+)/), 40); // the mark's pathLength
    expectHidden(d, num(/@keyframes inbox-untick \{ to \{ stroke-dashoffset: ([\d.]+)/), 40);
  });
  it('Inbox done chip, when not done', () => {
    expectHidden(dashes('\\.done-chip path'), num(/\.done-chip\[aria-pressed='false'\] path \{ stroke-dashoffset: ([\d.]+)/), 20); // its pathLength
  });
  // Inside the gap was not enough on an iPhone: a dot stayed in the middle of the checking ring. Hidden also means transparent.
  it('hidden check marks are transparent too', () => {
    expect(css).toMatch(/@keyframes inbox-tick \{ from \{ stroke-dashoffset: [\d.]+; opacity: 0; \}/);
    expect(css).toMatch(/@keyframes inbox-untick \{ to \{ stroke-dashoffset: [\d.]+; opacity: 0; \}/);
    expect(css).toMatch(/\.done-chip\[aria-pressed='false'\] path \{[^}]*opacity: 0;/);
  });
  it('squiggle loader', () => {
    const d = dashes('\\.squiggle svg');
    // The squiggle path is about 80 units long; 100 leaves room.
    expectHidden(d, num(/@keyframes squiggle \{ 0% \{ stroke-dashoffset: (-?[\d.]+)/), 100);
    expectHidden(d, num(/@keyframes squiggle \{.*100% \{ stroke-dashoffset: (-?[\d.]+)/), 100);
  });
});
