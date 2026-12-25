import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isRecent, markRecent } from '../../lib/recent';
import { finishedLast } from './finished-last';

const markedDone = (id: string) => isRecent('struck', `coursework:${id}`);

describe('the star is drawn only for finishing the last thing due', () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-11-01T04:59:00Z') }));
  afterEach(() => void vi.useRealTimers());

  it('the last item was just marked done', () => {
    markRecent('struck', 'coursework:essay');
    expect(finishedLast(['essay'], [], markedDone)).toBe(true);
  });
  it('the last two were marked done before the list reloaded', () => {
    markRecent('struck', 'coursework:a');
    markRecent('struck', 'coursework:b');
    expect(finishedLast(['a', 'b'], [], markedDone)).toBe(true);
  });
  it('something is still due, overdue work included', () => {
    markRecent('struck', 'coursework:done');
    expect(finishedLast(['overdue', 'done'], ['overdue'], markedDone)).toBe(false);
  });
  it('the last item was deleted, moved out of the week or erased', () => {
    expect(finishedLast(['deleted'], [], markedDone)).toBe(false);
  });
  it('the last item was deleted just after another was done', () => {
    markRecent('struck', 'coursework:first');
    expect(finishedLast(['first', 'last'], ['last'], markedDone)).toBe(false);
    expect(finishedLast(['last'], [], markedDone)).toBe(false);
  });
  it('one was done and the other left the window as the day turned', () => {
    markRecent('struck', 'coursework:finished');
    expect(finishedLast(['finished', 'expired'], [], markedDone)).toBe(false);
  });
  it('an item done earlier came back and was then deleted', () => {
    markRecent('struck', 'coursework:again');
    vi.advanceTimersByTime(60_000);
    expect(finishedLast(['again'], [], markedDone)).toBe(false);
  });
  it('the app opened with nothing due, or an empty list reloaded', () => {
    expect(finishedLast(undefined, [], markedDone)).toBe(false);
    expect(finishedLast([], [], markedDone)).toBe(false);
  });
});
