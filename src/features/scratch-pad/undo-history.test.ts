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

describe('undoing a list return', () => {
  const list = () => {
    let history = typed([['- milk', 0]]);
    history = record(history, '- milk', '- milk\n- ', 100, { was: 6, caret: 9 });
    return record(history, '- milk\n- ', '- milk\n- e', 200);
  };

  it('is one step of its own, apart from the typing on both sides', () => {
    const typing = stepBack(list(), '- milk\n- e')!;
    expect(typing.text).toBe('- milk\n- ');
    expect(stepBack(typing, typing.text)?.text).toBe('- milk');
  });

  it('puts the caret back where it was, both ways', () => {
    const added = stepBack(list(), '- milk\n- e')!;
    const undone = stepBack(added, added.text)!;
    expect(undone.caret).toBe(6);
    expect(stepForward(undone, undone.text)?.caret).toBe(9);
  });

  it('leaves the caret to the text for typing done elsewhere afterwards', () => {
    const listed = record(undefined, '- milk', '- milk\n- ', 0, { was: 6, caret: 9 });
    const elsewhere = record(listed, '- milk\n- ', 'x- milk\n- ', 5000);
    expect(stepBack(elsewhere, 'x- milk\n- ')?.caret).toBeUndefined();
  });
});
