import { describe, expect, it } from 'vitest';
import { continueList } from './lists';

const at = (marked: string) => {
  const [head, ...rest] = marked.split('|');
  return { text: head + rest.join(''), start: head.length, end: head.length + (rest.length > 1 ? rest[0].length : 0) };
};

const pressReturn = (marked: string) => {
  const { text, start, end } = at(marked);
  const list = continueList(text, `${text.slice(0, start)}\n${text.slice(end)}`, start + 1);
  return list && `${list.text.slice(0, list.caret)}|${list.text.slice(list.caret)}`;
};

describe('return in a list', () => {
  it.each([
    ['- milk|', '- milk\n- |'],
    ['* milk|', '* milk\n* |'],
    ['• milk|', '• milk\n• |'],
    ['1. milk|', '1. milk\n2. |'],
    ['9) milk|', '9) milk\n10) |'],
    ['  - milk|', '  - milk\n  - |'],
    ['\t2. milk|', '\t2. milk\n\t3. |'],
    ['99. milk|', '99. milk\n100. |'],
    ['Shop\n- milk|\nDone', 'Shop\n- milk\n- |\nDone'],
    ['- 5 eggs|', '- 5 eggs\n- |'],
  ])('starts the next line of %j with the same marker', (before, after) => {
    expect(pressReturn(before)).toBe(after);
  });

  it('splits an item, without carrying the space over', () => {
    expect(pressReturn('- milk| and eggs')).toBe('- milk\n- |and eggs');
    expect(pressReturn('- mi|lk')).toBe('- mi\n- |lk');
    expect(pressReturn('- |milk')).toBe('- \n- |milk');
  });

  it('continues after typing over a selection', () => {
    expect(pressReturn('- milk| and |eggs')).toBe('- milk\n- |eggs');
    expect(pressReturn('- |milk|')).toBe('- \n- |');
  });

  it.each([
    ['- |', '|'],
    ['- milk\n- |', '- milk\n|'],
    ['  * |', '|'],
    ['- milk\n•    |\nDone', '- milk\n|\nDone'],
    ['1. milk\n2. |', '1. milk\n|'],
  ])('ends the list on an item with no words: %j', (before, after) => {
    expect(pressReturn(before)).toBe(after);
  });

  it.each([
    '|- milk',
    '-| milk',
    '  |- milk',
    '-5 degrees|',
    '3.5 hours|',
    '12/4 exam|',
    '2026. |',
    '2026. graduate|',
    '--|',
    '-- note|',
    '-|',
    '1.|',
    'milk - eggs|',
    '✓ - milk|',
    '✓ milk|',
    '|',
  ])('leaves %j alone', (before) => {
    expect(pressReturn(before)).toBeNull();
  });

  it.each([
    ['1. a|\n2. b\n3. c', '1. a\n2. |\n3. b\n4. c'],
    ['1) a|b\n2) c', '1) a\n2) |b\n3) c'],
    ['9. a|\n10. b', '9. a\n10. |\n11. b'],
    ['1. a\n2. |\n3. b\n4. c', '1. a\n|\n2. b\n3. c'],
    ['  1. a|\n  2. b', '  1. a\n  2. |\n  3. b'],
  ])('renumbers the lines after %j', (before, after) => {
    expect(pressReturn(before)).toBe(after);
  });

  it.each([
    ['1. a|\n\n2. b', '1. a\n2. |\n\n2. b'],
    ['1. a|\n2) b', '1. a\n2. |\n2) b'],
    ['1. a|\n  2. b', '1. a\n2. |\n  2. b'],
    ['1. a|\n- b\n2. c', '1. a\n2. |\n- b\n2. c'],
    ['1. a|\n1. other list', '1. a\n2. |\n1. other list'],
    ['1. a|\n2. b\n7. c\n8. d', '1. a\n2. |\n3. b\n7. c\n8. d'],
    ['2. z\n1. a|', '2. z\n1. a\n2. |'],
    ['- a|\n2. b', '- a\n- |\n2. b'],
  ])('renumbers nothing outside the run: %j', (before, after) => {
    expect(pressReturn(before)).toBe(after);
  });

  it('only acts when one new line went in at the caret', () => {
    expect(continueList('- milk', '- milk\n- eggs\n', 14)).toBeNull();
    expect(continueList('- milk', '- milks', 7)).toBeNull();
    expect(continueList('', '- milk\n', 7)).toBeNull();
    expect(continueList('- milk\n', '- milk\n', 0)).toBeNull();
  });

  it.each([
    ['- milk\n-', '- milk\n'],
    ['- milk\n\n', '- milk\n'],
    ['- milk\nDone', '- milk\n'],
    ['1. a\nxx\n2. b', '1. a\n\n2. b'],
  ])('leaves %j alone when deleting makes it %j', (before, after) => {
    expect(continueList(before, after, after.indexOf('\n') + 1)).toBeNull();
  });

  it('says where the caret was before return', () => {
    expect(continueList('- milk', '- milk\n', 7)?.was).toBe(6);
  });
});
