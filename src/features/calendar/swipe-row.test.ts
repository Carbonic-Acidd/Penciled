import { describe, expect, it } from 'vitest';
import { slideFor } from './swipe-row';

describe('slideFor', () => {
  it('keeps the row under the finger, then holds it back so a long pull never carries it away', () => {
    expect(slideFor(-20)).toBe(0);
    expect(slideFor(40)).toBe(40);
    expect(slideFor(84)).toBe(84);
    expect(slideFor(104)).toBe(88);
    expect(slideFor(1000)).toBe(100);
  });
});
