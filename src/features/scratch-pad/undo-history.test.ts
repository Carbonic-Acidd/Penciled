import { describe, expect, it } from 'vitest';
import { caretAfter, record, stepBack, stepForward, type History } from './undo-history';

const typed = (steps: [text: string, at: number][], from = '') => {
  let text = from;
  let history: History | undefined;
  for (const [next, at] of steps) {
    history = record(history, text, next, at);
    text = next;
  }
  return history!;
};

describe('undoing typing in a note', () => {
  it('brings back everything one held Delete took, in one step', () => {
    const history = typed([['Mil', 0], ['Mi', 65], ['', 130]], 'Milk');
    expect(stepBack(history, '')?.text).toBe('Milk');
  });

  it('keeps a delete apart from the typing just before it', () => {
    const history = typed([['M', 0], ['Mi', 100], ['', 200]]);
    const once = stepBack(history, '')!;
    expect(once.text).toBe('Mi');
    expect(stepBack(once, 'Mi')?.text).toBe('');
  });

  it('keeps a change marked as its own step apart from the typing around it', () => {
    let history = record(typed([['hw.co', 0]]), 'hw.co', 'h-w.co', 100, 'replacing');
    history = record(history, 'h-w.co', 'h-w.co!', 200);
    const once = stepBack(history, 'h-w.co!')!;
    expect(once.text).toBe('h-w.co');
    expect(stepBack(once, 'h-w.co')?.text).toBe('hw.co');
  });

  it('starts a new step after a pause', () => {
    const history = typed([['Milk', 0], ['Milk eggs', 5000]]);
    expect(stepBack(history, 'Milk eggs')?.text).toBe('Milk');
  });

  it('keeps typing that was selected and pasted over right away', () => {
    const history = typed([['Milk', 0], ['Milk eggs', 200], ['A much longer pasted list', 400]]);
    expect(stepBack(history, 'A much longer pasted list')?.text).toBe('Milk eggs');
  });

  it('splits typing that never pauses, so one undo can’t empty the note', () => {
    const keys = Array.from({ length: 40 }, (_, i): [string, number] => ['x'.repeat(i + 1), i * 900]);
    expect(stepBack(typed(keys), 'x'.repeat(40))!.text.length).toBeGreaterThan(20);
  });

  it('redoes what was undone, until something new is typed', () => {
    const undone = stepBack(typed([['Milk', 0]]), 'Milk')!;
    expect(stepForward(undone, '')?.text).toBe('Milk');
    expect(stepForward(record(undone, '', 'Eggs', 100), 'Eggs')).toBeUndefined();
  });

  it('never merges typing into the step just undone', () => {
    const undone = stepBack(typed([['Milk', 0], ['Milk eggs', 5000]]), 'Milk eggs')!;
    expect(stepBack(record(undone, 'Milk', 'Milk tea', 5001), 'Milk tea')?.text).toBe('Milk');
  });

  it('has nothing to undo once the note was changed on another device', () => {
    const history = typed([['Milk', 0]]);
    expect(stepBack(history, 'Milk from my laptop')).toBeUndefined();
    const after = record(history, 'Milk from my laptop', 'Milk from my laptop!', 100);
    expect(stepBack(after, 'Milk from my laptop!')?.text).toBe('Milk from my laptop');
    expect(stepBack(stepBack(after, 'Milk from my laptop!')!, 'Milk from my laptop')).toBeUndefined();
  });

  it('puts the caret after the text that came back', () => {
    expect(caretAfter('Milk\nFilters', 'Milk\nEggs\nFilters')).toBe('Milk\nEggs'.length);
    expect(caretAfter('', 'Milk')).toBe(4);
    expect(caretAfter('Milk', '')).toBe(0);
  });
});
