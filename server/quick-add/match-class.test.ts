import { describe, expect, it } from 'vitest';
import { classMatchScore, classNumbers, matchClass, withoutClassNumbers } from './match-class.js';

const classes = [
  { id: 'cs', name: 'CS 3500 Object-Oriented Design' },
  { id: 'math', name: 'MATH 2331 Linear Algebra' },
  { id: 'phys', name: 'PHYS 1151 Physics' },
  { id: 'diffeq', name: 'MATH 2341 Differential Equations and Linear Algebra' },
];

describe('matchClass', () => {
  it('matches by course code with or without a space', () => {
    expect(matchClass('cs3500 quiz friday', classes)?.id).toBe('cs');
    expect(matchClass('MATH 2331 exam Monday', classes)?.id).toBe('math');
  });
  it('matches by a distinctive name word', () => {
    expect(matchClass('Physics midterm Jan 13', classes)?.id).toBe('phys');
    expect(matchClass('algebra homework due Friday', classes)?.id).toBe('math');
  });
  it('matches an abbreviation of two name words in a row', () => {
    expect(matchClass('I have a diff eq test on friday', classes)?.id).toBe('diffeq');
    expect(matchClass('lin alg exam thursday', classes)?.id).toBe('math');
    expect(matchClass('object oriented quiz', classes)?.id).toBe('cs');
    expect(matchClass('diff homework', classes)).toBeUndefined();
    const intros = [{ id: 'psy', name: 'Introduction to Psychology' }, { id: 'prog', name: 'Introduction to Programming' }];
    expect(matchClass('intro to programming quiz friday', intros)?.id).toBe('prog');
  });
  it('ignores generic words and non-matches', () => {
    expect(matchClass('Design club project', classes)).toBeUndefined();
    expect(matchClass('Generate club meeting', classes)).toBeUndefined();
  });
  it('tolerates typos in long name words, never in short or generic ones', () => {
    expect(matchClass('cancel my differnetial equations calss on monday', classes)?.id).toBe('diffeq');
    expect(matchClass('lienar algebra lecture canceled', classes)?.id).toBe('math');
    expect(matchClass('phsyics canceled', classes)?.id).toBe('phys');
    const more = [...classes, { id: 'st', name: 'CIVE 2221 Statics' }, { id: 'bio', name: 'BIOL 2299 Cancer Biology' }];
    expect(matchClass('cancle my statcs calss friday', more)?.id).toBe('st');
    // "cancel" is a command word, not a typo of "Cancer".
    expect(matchClass('cancel my dentist appointment', more)).toBeUndefined();
    expect(matchClass('Physical therapy friday', more)).toBeUndefined();
    expect(matchClass('Statistics review', more)).toBeUndefined();
  });
  it('matches acronyms of 3+ name words', () => {
    expect(matchClass('no OOD lecture tomorrow', classes)?.id).toBe('cs');
    expect(matchClass('cancel DELA monday', classes)?.id).toBe('diffeq');
    expect(matchClass('cancelled FYW tuesday', [{ id: 'engw', name: 'ENGW 1111 First-Year Writing' }])?.id).toBe('engw');
    expect(matchClass('the day off', [{ id: 'x', name: 'Theory of Heat Engines' }])).toBeUndefined();
  });
  it('matches one shortened name word ("phys") or two squashed together ("diffeq"), never half a nickname', () => {
    const verifier = [classes[1], classes[3], { id: 'st', name: 'CIVE 2221 Statics' }, { id: 'pfe', name: 'PHYS 1151 Physics for Engineering' }];
    expect(matchClass('cancel phys monday', verifier)?.id).toBe('pfe');
    expect(matchClass('finished my phys lab reprot', verifier)?.id).toBe('pfe');
    expect(matchClass('cancel diffeq class on 12/14', verifier)?.id).toBe('diffeq');
    expect(matchClass('linalg quiz friday', verifier)?.id).toBe('math');
    expect(matchClass('skip stat friday', verifier)?.id).toBe('st');
    expect(matchClass('diff homework', verifier)).toBeUndefined();
    expect(matchClass('Lunch with Mark tomorrow noon', [{ id: 'mkt', name: 'MKTG 2201 Marketing' }])).toBeUndefined();
  });
  it('prefers the class whose name the words cover best', () => {
    const flipped = [classes[3], classes[1]]; // diff eq listed first
    expect(matchClass('lin alg exam thursday', flipped)?.id).toBe('math');
    expect(matchClass('algebra homework', flipped)?.id).toBe('math');
    expect(classMatchScore('cs3500 quiz', 'CS 3500 Object-Oriented Design')).toBe(100);
    expect(classMatchScore('dinner with sam', 'CS 3500 Object-Oriented Design')).toBe(0);
  });
});

describe('numbers in class names', () => {
  const calc = 'MATH 1342 Calculus 2 for Science and Engineering';
  it('owns the number of the name or code said after a class word, never a date or time', () => {
    expect(classNumbers('cancel calc 2 jan 4', calc)).toEqual({ owned: [{ word: 'calc', number: '2' }], clash: false });
    expect(classNumbers('calculus ii exam', calc).owned).toEqual([{ word: 'calculus', number: 'ii' }]);
    expect(classNumbers('math 1342 quiz', calc).owned).toEqual([{ word: 'math', number: '1342' }]);
    expect(classNumbers('calc 3/4', calc)).toEqual({ owned: [], clash: false });
    expect(classNumbers('calc 2pm review', calc)).toEqual({ owned: [], clash: false });
    expect(withoutClassNumbers('Cancel Calc 2 jan 4', [calc])).toBe('Cancel Calc  jan 4');
  });
  it('a different small number is another class', () => {
    expect(classNumbers('cancel calc 3 monday', calc).clash).toBe(true);
    expect(classMatchScore('cancel calc 3 monday', calc)).toBe(0);
    expect(classMatchScore('cancel calc 2 monday', calc)).toBeGreaterThan(0);
    expect(classMatchScore('calc hw 3 due friday', calc)).toBeGreaterThan(0); // the 3 follows "hw"
  });
});

describe('subject and nickname typos', () => {
  it('reads a slip of a 4+ letter subject or a 5+ letter nickname', () => {
    expect(classMatchScore('cancel phill friday', 'PHIL 1145 Technology and Human Values')).toBe(5.5);
    expect(classMatchScore('cancel pysch monday', 'PSYC 3458 Social Psychology')).toBeGreaterThan(4);
    expect(classMatchScore('cancel the state fair', 'STAT 2000 Statistics')).toBe(0);
  });
});
