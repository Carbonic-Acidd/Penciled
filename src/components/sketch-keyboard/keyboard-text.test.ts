import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  backspace,
  currentWord,
  deleteWord,
  doubleSpacePeriod,
  insert,
  moveCaret,
  punctuate,
  replaceWord,
  wantsCaps,
  type Field,
} from './keyboard-text';

/** A field from text where one | marks the caret and two |s mark a selection. */
const f = (marked: string): Field => {
  const start = marked.indexOf('|');
  const second = marked.indexOf('|', start + 1);
  const end = second === -1 ? start : second - 1;
  return { value: marked.replaceAll('|', ''), start, end };
};

/** The field written back with | markers, for readable expectations. */
const show = (field: Field | null) => {
  if (!field) return null;
  const { value, start, end } = field;
  return start === end ? value.slice(0, start) + '|' + value.slice(start) : value.slice(0, start) + '|' + value.slice(start, end) + '|' + value.slice(end);
};

describe('the test helper', () => {
  it('reads a caret and a selection', () => {
    expect(f('ab|c')).toEqual({ value: 'abc', start: 2, end: 2 });
    expect(f('a|bc|d')).toEqual({ value: 'abcd', start: 1, end: 3 });
    expect(show(f('a|bc|d'))).toBe('a|bc|d');
  });
});

describe('insert', () => {
  it('types at the end', () => expect(show(insert(f('Lunch|'), ' '))).toBe('Lunch |'));
  it('types in the middle', () => expect(show(insert(f('Lunch |Sam'), 'with '))).toBe('Lunch with |Sam'));
  it('types at the start', () => expect(show(insert(f('|unch'), 'L'))).toBe('L|unch'));
  it('replaces a selection', () => expect(show(insert(f('Lunch |Fri| 3pm'), 'Sat'))).toBe('Lunch Sat| 3pm'));
  it('deletes a selection when given nothing', () => expect(show(insert(f('a|bc|d'), ''))).toBe('a|d'));
  it('takes an emoji', () => expect(show(insert(f('Party |'), '🎉'))).toBe('Party 🎉|'));
});

describe('backspace', () => {
  it('deletes the character before the caret', () => expect(show(backspace(f('Lunch|')))).toBe('Lunc|'));
  it('deletes in the middle', () => expect(show(backspace(f('Lunch w|ith')))).toBe('Lunch |ith'));
  it('does nothing at the start', () => expect(show(backspace(f('|Lunch')))).toBe('|Lunch'));
  it('does nothing in an empty field', () => expect(show(backspace(f('|')))).toBe('|'));
  it('deletes a selection only', () => expect(show(backspace(f('Lunch |with |Sam')))).toBe('Lunch |Sam'));
  it('deletes a surrogate-pair emoji in one step', () => expect(show(backspace(f('Party 🎉|')))).toBe('Party |'));
  it('deletes an emoji in the middle', () => expect(show(backspace(f('a🎉|b')))).toBe('a|b'));
  it('deletes a ZWJ family in one step', () => expect(show(backspace(f('Dinner 👨‍👩‍👧|')))).toBe('Dinner |'));
  it('deletes a skin-toned emoji in one step', () => expect(show(backspace(f('ok 👍🏽|')))).toBe('ok |'));
  it('deletes a flag in one step', () => expect(show(backspace(f('Trip 🇫🇷|')))).toBe('Trip |'));
  it('deletes a letter with a combining accent in one step', () => expect(show(backspace(f('Cafe\u0301|')))).toBe('Caf|'));
});

describe('backspace and moveCaret without Intl.Segmenter', () => {
  afterEach(() => (vi.unstubAllGlobals(), vi.resetModules()));

  const load = async () => {
    vi.stubGlobal('Intl', Object.create(Intl, { Segmenter: { value: undefined } }));
    vi.resetModules();
    return import('./keyboard-text');
  };

  it('still deletes surrogate pairs, ZWJ sequences, skin tones and accents whole', async () => {
    const text = await load();
    expect(show(text.backspace(f('Party 🎉|')))).toBe('Party |');
    expect(show(text.backspace(f('Dinner 👨‍👩‍👧|')))).toBe('Dinner |');
    expect(show(text.backspace(f('ok 👍🏽|')))).toBe('ok |');
    expect(show(text.backspace(f('❤️|')))).toBe('|');
    expect(show(text.backspace(f('Cafe\u0301|')))).toBe('Caf|');
    expect(show(text.backspace(f('ab|')))).toBe('a|');
  });

  it('takes a flag one half at a time, as the simple fallback', async () => {
    const text = await load();
    expect(show(text.backspace(f('🇫🇷|')))).toBe('🇫|');
  });

  it('still moves over an emoji whole', async () => {
    const text = await load();
    expect(show(text.moveCaret(f('a|👨‍👩‍👧b'), 1))).toBe('a👨‍👩‍👧|b');
    expect(show(text.moveCaret(f('a👍🏽|b'), -1))).toBe('a|👍🏽b');
  });
});

describe('deleteWord', () => {
  it('deletes the word before the caret', () => expect(show(deleteWord(f('Lunch with|')))).toBe('Lunch |'));
  it('deletes the spaces before the caret with the word', () => expect(show(deleteWord(f('Lunch with  |')))).toBe('Lunch |'));
  it('deletes the first word to the start', () => expect(show(deleteWord(f('Lunch|')))).toBe('|'));
  it('deletes only spaces when nothing else is before them', () => expect(show(deleteWord(f('   |Lunch')))).toBe('|Lunch'));
  it('does nothing at the start', () => expect(show(deleteWord(f('|Lunch')))).toBe('|Lunch'));
  it('deletes a selection only', () => expect(show(deleteWord(f('Lunch |with| Sam')))).toBe('Lunch | Sam'));
  it('works with the caret in the middle', () => expect(show(deleteWord(f('Lunch with |Sam')))).toBe('Lunch |Sam'));
  it('deletes part of a word when the caret is inside it', () => expect(show(deleteWord(f('Lunch wi|th')))).toBe('Lunch |th'));
  it('keeps apostrophes inside the word', () => expect(show(deleteWord(f("Lunch at Sam's |")))).toBe('Lunch at |'));
  it('keeps curly apostrophes inside the word', () => expect(show(deleteWord(f('Lunch at Sam’s|')))).toBe('Lunch at |'));

  it('takes "3-4pm" apart a run at a time', () => {
    let field = f('Fri 3-4pm|');
    const steps: (string | null)[] = [];
    for (let k = 0; k < 4; k++) steps.push(show((field = deleteWord(field))));
    expect(steps).toEqual(['Fri 3-|', 'Fri 3|', 'Fri |', '|']);
  });

  it('deletes a punctuation run whole', () => expect(show(deleteWord(f('Wait...|')))).toBe('Wait|'));
  it('deletes a comma and the space after it', () => expect(show(deleteWord(f('Lunch, |')))).toBe('Lunch|'));
  it('deletes an emoji run whole', () => expect(show(deleteWord(f('Party 🎉🎉|')))).toBe('Party |'));
  it('deletes an emoji with a variation selector whole', () => expect(show(deleteWord(f('Date ❤️|')))).toBe('Date |'));
  it('deletes across a newline as whitespace', () => expect(show(deleteWord(f('Lunch\n|')))).toBe('|'));
});

describe('moveCaret', () => {
  it('moves left', () => expect(show(moveCaret(f('Lunch| with'), -1))).toBe('Lunc|h with'));
  it('moves right', () => expect(show(moveCaret(f('Lunch| with'), 1))).toBe('Lunch |with'));
  it('moves several characters', () => expect(show(moveCaret(f('Lunch| with'), 3))).toBe('Lunch wi|th'));
  it('clamps at the start', () => expect(show(moveCaret(f('Lu|nch'), -10))).toBe('|Lunch'));
  it('clamps at the end', () => expect(show(moveCaret(f('Lu|nch'), 10))).toBe('Lunch|'));
  it('stays put when moved by zero', () => expect(show(moveCaret(f('Lu|nch'), 0))).toBe('Lu|nch'));
  it('collapses a selection to its start going left', () => expect(show(moveCaret(f('Lunch |with| Sam'), -1))).toBe('Lunch |with Sam'));
  it('collapses a selection to its end going right', () => expect(show(moveCaret(f('Lunch |with| Sam'), 1))).toBe('Lunch with| Sam'));
  it('keeps going past a collapsed selection', () => expect(show(moveCaret(f('Lunch |with| Sam'), 3))).toBe('Lunch with S|am'));
  it('moves over a surrogate pair whole', () => expect(show(moveCaret(f('a|🎉b'), 1))).toBe('a🎉|b'));
  it('moves back over a surrogate pair whole', () => expect(show(moveCaret(f('a🎉|b'), -1))).toBe('a|🎉b'));
  it('moves over a ZWJ family whole', () => expect(show(moveCaret(f('a|👨‍👩‍👧b'), 1))).toBe('a👨‍👩‍👧|b'));
  it('keeps the text unchanged', () => expect(moveCaret(f('Lu|nch'), 2).value).toBe('Lunch'));
});

describe('wantsCaps', () => {
  it.each([
    '|',
    '   |',
    '|Lunch',
    'Lunch at noon. |',
    'Lunch at noon.  |',
    'Done! |',
    'Milk\n☐\u2002|',
    'Milk\n•\u2002|',
    'Milk\n12.\u2002|',
    'Free? |',
    'Lunch\n|',
    'Lunch\n  |',
    'Lunch at 3pm. |',
    'Wait... |',
    'He said "go." |',
    'Lunch (at noon.) |',
    'Lunch. |with',
  ])('is on for %j', (text) => expect(wantsCaps(f(text))).toBe(true));

  it.each([
    'L|',
    'Lunch |',
    'Lunch.|',
    'Lunch, |',
    'Lunch at 3 a.m. |',
    'Lunch at 3 p.m. |',
    'Lunch at 3 P.M. |',
    'Snacks e.g. |',
    'Notes i.e. |',
    'Celtics vs. |',
    'Meet Dr. |',
    'Meet Mr. |',
    'Meet Ms. |',
    'Meet Mrs. |',
    'Lunch on Newbury St. |',
    'Meet J. |',
    'Brunch Sat. |',
    'Exam Dec. |',
    'Meet (Dr. |',
    'Lunch |with. Sam',
  ])('is off for %j', (text) => expect(wantsCaps(f(text))).toBe(false));

  it('looks at the start of a selection', () => expect(wantsCaps(f('Done. |word|'))).toBe(true));
});

describe('currentWord', () => {
  it('finds the word at the end', () => expect(currentWord(f('Lunch wi|'))).toEqual({ word: 'wi', from: 6 }));
  it('finds the word before a caret in the middle', () => expect(currentWord(f('Lunch wi|th Sam'))).toEqual({ word: 'wi', from: 6 }));
  it('is empty after a space', () => expect(currentWord(f('Lunch |'))).toEqual({ word: '', from: 6 }));
  it('is empty at the start', () => expect(currentWord(f('|Lunch'))).toEqual({ word: '', from: 0 }));
  it('includes digits', () => expect(currentWord(f('Fri 3pm|'))).toEqual({ word: '3pm', from: 4 }));
  it('stops at punctuation', () => expect(currentWord(f('3-4pm|'))).toEqual({ word: '4pm', from: 2 }));
  it('keeps apostrophes inside', () => expect(currentWord(f("Sam's|"))).toEqual({ word: "Sam's", from: 0 }));
  it('keeps curly apostrophes inside', () => expect(currentWord(f('don’t|'))).toEqual({ word: 'don’t', from: 0 }));
  it('keeps a trailing apostrophe', () => expect(currentWord(f("the students'|"))).toEqual({ word: "students'", from: 4 }));
  it('drops a leading apostrophe', () => expect(currentWord(f("say 'hi|"))).toEqual({ word: 'hi', from: 5 }));
  it('is empty for a lone apostrophe', () => expect(currentWord(f("say '|"))).toEqual({ word: '', from: 5 }));
  it('is empty for lone curly apostrophes', () => expect(currentWord(f('’’|'))).toEqual({ word: '', from: 2 }));
  it('includes accented letters', () => expect(currentWord(f('at Café|'))).toEqual({ word: 'Café', from: 3 }));
  it('includes combining accents', () => expect(currentWord(f('Cafe\u0301|'))).toEqual({ word: 'Cafe\u0301', from: 0 }));
  it('stops at an emoji', () => expect(currentWord(f('🎉hi|'))).toEqual({ word: 'hi', from: 2 }));
  it('uses the start of a selection', () => expect(currentWord(f('Lun|ch|'))).toEqual({ word: 'Lun', from: 0 }));
});

describe('replaceWord', () => {
  it('replaces the word and adds a space', () => expect(show(replaceWord(f('Lunch wi|'), 6, 'with', true))).toBe('Lunch with |'));
  it('replaces without a space', () => expect(show(replaceWord(f('Lunch wi|'), 6, 'with', false))).toBe('Lunch with|'));
  it('replaces with the caret in the middle', () => expect(show(replaceWord(f('Lunch wi| Sam'), 6, 'with', false))).toBe('Lunch with| Sam'));
  it('steps over a space that is already there', () => expect(show(replaceWord(f('Lunch wi| Sam'), 6, 'with', true))).toBe('Lunch with |Sam'));
  it('adds a space before other text', () => expect(show(replaceWord(f('Lunch wi|Sam'), 6, 'with', true))).toBe('Lunch with |Sam'));
  it('keeps text after the caret', () => expect(show(replaceWord(f('teh| exam'), 0, 'the', true))).toBe('the |exam'));
  it('replaces through a selection', () => expect(show(replaceWord(f('Lunch wi|th S|am'), 6, 'with', true))).toBe('Lunch with |am'));
  it('inserts at an empty word', () => expect(show(replaceWord(f('Lunch |'), 6, 'with', true))).toBe('Lunch with |'));
  it('fixes the case of a word', () => expect(show(replaceWord(f('diff eq|'), 5, 'EQ', true))).toBe('diff EQ |'));
});

describe('doubleSpacePeriod', () => {
  it('turns two spaces after a word into ". "', () => expect(show(doubleSpacePeriod(f('Lunch  |')))).toBe('Lunch. |'));
  it('works after a digit', () => expect(show(doubleSpacePeriod(f('Fri 3pm  |')))).toBe('Fri 3pm. |'));
  it('works with the caret in the middle', () => expect(show(doubleSpacePeriod(f('Lunch  |Sam')))).toBe('Lunch. |Sam'));
  it('works after a closing paren', () => expect(show(doubleSpacePeriod(f('Lunch (Tatte)  |')))).toBe('Lunch (Tatte). |'));
  it('works after a closing quote', () => expect(show(doubleSpacePeriod(f('Read "Dune"  |')))).toBe('Read "Dune". |'));
  it('works after a curly apostrophe', () => expect(show(doubleSpacePeriod(f('the students’  |')))).toBe('the students’. |'));
  it('works after a non-Latin letter', () => expect(show(doubleSpacePeriod(f('Café  |')))).toBe('Café. |'));
  it('works after a single letter word', () => expect(show(doubleSpacePeriod(f('a  |')))).toBe('a. |'));

  it.each([
    ['after a period', 'Lunch.  |'],
    ['after a comma', 'Lunch,  |'],
    ['after a period and space', 'Lunch. |'],
    ['with three spaces', 'Lunch   |'],
    ['at the start', '  |'],
    ['with one space', 'Lunch |'],
    ['with no space', 'Lunch|'],
    ['after an emoji', 'Party 🎉  |'],
    ['after only a closing quote', '"  |'],
    ['with a selection', 'Lunch  |x|'],
    ['when the spaces are after the caret', 'Lunch|  '],
  ])('is null %s', (_, text) => expect(doubleSpacePeriod(f(text))).toBeNull());
});

describe('punctuate', () => {
  it.each([',', '.', '!', '?', ';'])('pulls %j onto the word after an auto space', (mark) =>
    expect(show(punctuate(f('Lunch |'), mark, true))).toBe(`Lunch${mark} |`),
  );

  it('pulls a colon onto a word and keeps the space', () => expect(show(punctuate(f('Note |'), ':', true))).toBe('Note: |'));
  it('leaves no space after a colon that follows a digit', () => expect(show(punctuate(f('at 3 |'), ':', true))).toBe('at 3:|'));
  it('works with the caret in the middle', () => expect(show(punctuate(f('Lunch |Sam'), ',', true))).toBe('Lunch, |Sam'));
  it('steps over a space that is already there', () => expect(show(punctuate(f('Lunch | Sam'), ',', true))).toBe('Lunch, |Sam'));
  it('is a plain insert without an auto space', () => expect(show(punctuate(f('Lunch |'), ',', false))).toBe('Lunch ,|'));
  it('is a plain insert when no space is before the caret', () => expect(show(punctuate(f('Lunch|'), ',', true))).toBe('Lunch,|'));
  it('is a plain insert after two spaces', () => expect(show(punctuate(f('Lunch  |'), ',', true))).toBe('Lunch  ,|'));
  it('is a plain insert after a lone space', () => expect(show(punctuate(f(' |'), ',', true))).toBe(' ,|'));
  it('is a plain insert for other marks', () => expect(show(punctuate(f('Lunch |'), '-', true))).toBe('Lunch -|'));
  it('is a plain insert over a selection', () => expect(show(punctuate(f('Lunch |Sam|'), ',', true))).toBe('Lunch ,|'));
});
