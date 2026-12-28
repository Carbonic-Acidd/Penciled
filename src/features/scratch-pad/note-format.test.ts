import { describe, expect, it } from 'vitest';
import { composeInto, flipStyle, hasStyle, isList, looksOf, outsideMark, pencilLine, plainText, readLines, readNote, renumber, stylesAt, tick, toggleList, toggleStyle, typeInto, writeNote, type List, type Selected, type Style } from './note-format';

const gap = '\u2002';
const box = `☐${gap}`;
const ticked = `☒${gap}`;
const dot = `•${gap}`;
const n = (number: number) => `${number}.${gap}`;

const note = (marked: string): Selected => {
  const start = marked.indexOf('[') >= 0 ? marked.indexOf('[') : marked.indexOf('|');
  const end = marked.indexOf('[') >= 0 ? marked.indexOf(']') - 1 : start;
  const text = marked.replace(/[[\]|]/g, '');
  return { text, styles: Array<number>(text.length).fill(0), start, end };
};
const show = ({ text, start, end }: Selected) => (start === end ? `${text.slice(0, start)}|${text.slice(start)}` : `${text.slice(0, start)}[${text.slice(start, end)}]${text.slice(end)}`);
const list = (marked: string, kind: List) => show(toggleList(note(marked), kind));
const styled = (marked: string, ...styles: Style[]) => styles.reduce((next, style) => toggleStyle(next, style) ?? next, note(marked));
const inStyle = ({ text, styles }: Selected, style: Style) => [...text].map((c, i) => (hasStyle(styles[i], style) ? c : '·')).join('');
const typed = (before: string, after: string) => {
  const to = note(after);
  return show(typeInto(note(before), to.text, to.start));
};

describe('saving a formatted note', () => {
  it('keeps overlapping styles through a save', () => {
    const both = toggleStyle({ ...styled('[Read ch 4] tonight', 'bold'), start: 5, end: 17 }, 'highlight')!;
    const { text, styles } = readNote(writeNote(both));
    expect({ text, styles }).toEqual({ text: both.text, styles: both.styles });
    expect(inStyle(both, 'bold')).toBe('Read ch 4········');
    expect(inStyle(both, 'highlight')).toBe('·····ch 4 tonight');
  });

  it('leaves a plain note exactly as it was typed', () => {
    const body = '2 * 3 * 4 and **stars** _under_ <b>\n\n1. typed';
    expect(writeNote(readNote(body))).toBe(body);
    expect(looksOf(readNote(body))).toEqual({ formatted: false, hasChecks: false });
  });

  it('reads as plain words where formatting isn’t known', () => {
    expect(plainText(writeNote(styled('[Milk] and eggs', 'bold', 'italic', 'underline', 'strike', 'highlight')))).toBe('Milk and eggs');
  });
});

describe('styling words', () => {
  it('styles only the highlighted words, and takes the style off again', () => {
    const bold = styled('Buy [milk] now', 'bold');
    expect(inStyle(bold, 'bold')).toBe('····milk····');
    expect(inStyle(toggleStyle(bold, 'bold')!, 'bold')).toBe('············');
  });

  it('styles the rest when only some of it has the style', () => {
    const some = { ...styled('Buy [milk] now', 'bold'), start: 0, end: 12 };
    expect(hasStyle(stylesAt(some), 'bold')).toBe(false);
    expect(inStyle(toggleStyle(some, 'bold')!, 'bold')).toBe('Buy milk now');
  });

  it('leaves list marks out of it', () => {
    expect(inStyle(styled(`[${dot}Milk\n${dot}Eggs]`, 'underline'), 'underline')).toBe('··Milk···Eggs');
  });

  it('has nothing to style at a caret', () => {
    expect(toggleStyle(note('Milk|'), 'bold')).toBeNull();
  });

  it('carries on in the style before the caret, or in the one just picked', () => {
    const bold = styled('[Milk]', 'bold');
    expect(inStyle(typeInto(bold, 'Milk!', 5), 'bold')).toBe('Milk!');
    expect(inStyle(typeInto(bold, 'Milk!', 5, 0), 'bold')).toBe('Milk·');
    expect(inStyle(typeInto(note('Milk|'), 'Milk!', 5, flipStyle(0, 'italic')), 'italic')).toBe('····!');
  });

  it('keeps the style of words typed over, and of the words around a deletion', () => {
    const middle = styled('Buy [milk] now', 'bold');
    expect(inStyle(typeInto(middle, 'Buy tea now', 7), 'bold')).toBe('····tea····');
    expect(inStyle(typeInto(middle, 'milk now', 0), 'bold')).toBe('milk····');
  });

  it('clears a style from line breaks too, so it doesn’t come back on the next line', () => {
    const typedBold = typeInto(typeInto(note('|'), 'Ti\n', 3, flipStyle(0, 'bold')), 'Ti\nM', 4);
    const plain = toggleStyle({ ...typedBold, start: 0, end: 4 }, 'bold')!;
    expect(looksOf(plain).formatted).toBe(false);
    expect(hasStyle(stylesAt({ ...plain, start: 3, end: 3 }), 'bold')).toBe(false);
  });

  it('never saves half an emoji', () => {
    const swapped = typeInto(note('[😀]'), '😁', 2, flipStyle(0, 'bold'));
    expect(writeNote(swapped)).toBe('\u206a😁\u206a');
  });

  it('drops hidden style switches from pasted text', () => {
    expect(typeInto(note('|'), 'a\u206ab', 3)).toMatchObject({ text: 'ab', styles: [0, 0], start: 2 });
  });
});

describe('starting and ending lists', () => {
  it('turns every highlighted line into items, skipping blank ones', () => {
    expect(list('Mi[lk\n\nEggs]\nTea', 'bullet')).toBe(`${dot}Mi[lk\n\n${dot}Eggs]\nTea`);
    expect(list('[Milk\nEggs]', 'number')).toBe(`${n(1)}[Milk\n${n(2)}Eggs]`);
    expect(list('[Milk\nEggs\n]Tea', 'check')).toBe(`${box}[Milk\n${box}Eggs\n]Tea`);
  });

  it('starts on the next line when nothing is highlighted', () => {
    expect(list('Groceries|', 'check')).toBe(`Groceries\n${box}|`);
    expect(list('Gro|ceries\nMilk', 'bullet')).toBe(`Groceries\n${dot}|\nMilk`);
  });

  it('starts right here on an empty line', () => {
    expect(list('|', 'number')).toBe(`${n(1)}|`);
    expect(list('Groceries\n|', 'bullet')).toBe(`Groceries\n${dot}|`);
  });

  it('starts the new item plain under a bold line', () => {
    expect(inStyle(toggleList({ ...styled('[Groceries]', 'bold'), start: 9 }, 'bullet'), 'bold')).toBe('Groceries···');
  });

  it('switches one kind for another and back to plain', () => {
    expect(list(`${dot}Mi|lk`, 'number')).toBe(`${n(1)}Mi|lk`);
    expect(list(`[${ticked}Milk\n${box}Eggs]`, 'check')).toBe('[Milk\nEggs]');
    expect(list(`${ticked}Milk|`, 'bullet')).toBe(`${dot}Milk|`);
  });

  it('keeps a tick when the lines around it join the list', () => {
    expect(list(`${ticked}[Milk\nEggs]`, 'check')).toBe(`${ticked}[Milk\n${box}Eggs]`);
  });

  it('says which list the lines are in', () => {
    expect(isList(note(`[${box}Milk\n${ticked}Eggs]`), 'check')).toBe(true);
    expect(isList(note(`[${dot}Milk\nEggs]`), 'bullet')).toBe(false);
    expect(isList(note('|'), 'bullet')).toBe(false);
  });
});

describe('typing in a list', () => {
  it.each([
    ['a bullet', `${dot}Milk|`, `${dot}Milk\n|`, `${dot}Milk\n${dot}|`],
    ['a ticked box, unticked', `${ticked}Milk|`, `${ticked}Milk\n|`, `${ticked}Milk\n${box}|`],
    ['the next number, and counts the rest again', `${n(1)}a|\n${n(2)}b`, `${n(1)}a\n|\n${n(2)}b`, `${n(1)}a\n${n(2)}|\n${n(3)}b`],
    ['the end of the list on an empty item', `${dot}a\n${dot}|`, `${dot}a\n${dot}\n|`, `${dot}a\n|`],
    ['an item above, leaving the tick with its words', `${ticked}|Milk`, `${ticked}\n|Milk`, `${box}\n${ticked}|Milk`],
    ['a plain line under a plain line', 'Milk|', 'Milk\n|', 'Milk\n|'],
  ])('Enter gives %s', (_, before, after, wanted) => {
    expect(typed(before, after)).toBe(wanted);
  });

  it.each([
    ['makes an item plain from the start of its words', `a\n${box}|Milk`, 'a\n☐|Milk', 'a\n|Milk'],
    ['makes a numbered item plain', `${n(1)}a\n${n(2)}|b\n${n(3)}c`, `${n(1)}a\n2.|b\n${n(3)}c`, `${n(1)}a\n|b\n${n(1)}c`],
    ['joins an item onto the line above without its mark', `${box}Milk\n${box}|Eggs`, `${box}Milk|${box}Eggs`, `${box}Milk|Eggs`],
    ['leaves the next item alone', `${box}a\nx|\n${box}b`, `${box}a\n|\n${box}b`, `${box}a\n|\n${box}b`],
    ['takes a mark cut in half away', `${dot}Milk|`, '•|', '|'],
  ])('Backspace %s', (_, before, after, wanted) => {
    expect(typed(before, after)).toBe(wanted);
  });

  it.each([
    ['above the line it lands on', `${ticked}|Milk`, `${ticked}${box}Eggs\n|Milk`, `${box}Eggs\n${ticked}|Milk`],
    ['into an empty item', `${box}|`, `${box}${dot}Eggs|`, `${dot}Eggs|`],
    ['in front of its words', `${box}|Milk`, `${box}${box}Eggs|Milk`, `${box}Eggs|Milk`],
  ])('pastes a copied item %s with one mark each', (_, before, after, wanted) => {
    expect(typed(before, after)).toBe(wanted);
  });

  it('takes the rest of a mark along when only part of it was selected', () => {
    expect(typed(`a[b\n☐]${gap}Milk`, `a|${gap}Milk`)).toBe('a|Milk');
  });

  it('leaves the text alone until an accent or a Japanese word is finished', () => {
    const before = note(`${n(1)}[a\n${n(2)}b]\n${n(3)}c`);
    const after = `${n(1)}か\n${n(3)}c`;
    expect(composeInto(before, after, 4).text).toBe(after);
    expect(renumber(composeInto(before, after, 4)).text).toBe(`${n(1)}か\n${n(2)}c`);
  });

  it('renumbers a very long list quickly', () => {
    const lines = Array.from({ length: 5000 }, (_, i) => `${n(i + 1)}x`);
    const began = performance.now();
    const next = typeInto(note(`|${lines.join('\n')}`), `${lines[0]}\n${lines.slice(1).join('\n')}`.replace('x\n', 'x\n\n'), 5);
    expect(next.text.endsWith(`${n(5001)}x`)).toBe(true);
    expect(performance.now() - began).toBeLessThan(500);
  });

  it('counts past nine without losing the caret', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `${n(i + 1)}x`).join('\n');
    expect(typed(`${nine}|`, `${nine}\n|`)).toBe(`${nine}\n${n(10)}|`);
  });

  it('starts counting again after a plain line', () => {
    expect(list(`${n(1)}a\nb\n[c]`, 'number')).toBe(`${n(1)}a\nb\n${n(1)}[c]`);
  });

  it('keeps typing in bold on the next item', () => {
    const bold = { ...styled(`${dot}[Milk]`, 'bold'), start: 6 };
    const next = typeInto(bold, `${dot}Milk\n`, 7);
    expect(hasStyle(stylesAt(next), 'bold')).toBe(true);
  });

  it('counts only its own marks, so pasted look-alikes stay plain text', () => {
    expect(readLines('☑ Milk\n[ ] Eggs\n1. typed\n- dash\n☐ spaced').every((line) => line.kind === 'plain')).toBe(true);
  });
});

describe('boxes and the caret', () => {
  it('ticks and unticks without moving anything else', () => {
    const once = tick(note(`a\n${box}Mi|lk`), 2);
    expect(show(once)).toBe(`a\n${ticked}Mi|lk`);
    expect(show(tick(once, 2))).toBe(`a\n${box}Mi|lk`);
  });

  it('keeps the caret out of a mark, and lets Left reach the line above', () => {
    const text = `ab\n${n(1)}c`;
    expect(outsideMark(text, 3, { text, at: 7 })).toBe(6);
    expect(outsideMark(text, 5, { text, at: 6 })).toBe(2);
    expect(outsideMark(text, 2, { text, at: 5 })).toBe(2);
  });

  it('draws a line as wide as the words', () => {
    expect(pencilLine(100, 3)).toMatch(/^M0 [\d.]+(Q[\d. ]+)+$/);
    expect(pencilLine(100, 3)).toContain(' 100 ');
  });
});
