import { describe, expect, it } from 'vitest';
import { autocorrect, keep, makeLexicon, nextLetterOdds, suggest } from './keyboard-words';

const own = ['Tatte', 'Statics', 'Linear Algebra', 'Generate club meeting', 'Lunch with Sam at Tatte', 'CS3500 Object-Oriented Design'];
const lex = makeLexicon(own);
const plain = makeLexicon([]);

describe('suggest: completions', () => {
  it('completes common calendar words', () => {
    expect(suggest(plain, 'tom')).toContain('tomorrow');
    expect(suggest(plain, 'fri').some((w) => w === 'Friday' || w === 'Fri')).toBe(true);
    expect(suggest(plain, 'wedn')[0]).toBe('Wednesday');
    expect(suggest(plain, 'hom')).toContain('homework');
  });

  it('puts own words first, in their own casing', () => {
    expect(suggest(lex, 'Tat')[0]).toBe('Tatte');
    expect(suggest(lex, 'tat')[0]).toBe('Tatte');
    expect(suggest(lex, 'sta')[0]).toBe('Statics');
    expect(suggest(lex, 'cs')[0]).toBe('CS3500');
  });

  it('returns at most 3 distinct words and never the literal typed text', () => {
    for (const w of ['t', 'th', 'exa', 'teh', 'Mon', 'zzzz', 'the']) {
      const out = suggest(lex, w);
      expect(out.length).toBeLessThanOrEqual(3);
      expect(new Set(out).size).toBe(out.length);
      expect(out).not.toContain(w);
    }
  });

  it('offers corrections for a mistyped word', () => {
    expect(suggest(plain, 'teh')[0]).toBe('the');
    expect(suggest(plain, 'exma')).toContain('exam');
    expect(suggest(plain, 'tomorow')[0]).toBe('tomorrow');
    expect(suggest(plain, 'dont')[0]).toBe("don't");
  });

  it('finds nothing for gibberish', () => {
    expect(suggest(plain, 'qzxj')).toEqual([]);
  });
});

describe('suggest: case', () => {
  it('follows the typed case pattern', () => {
    expect(suggest(plain, 'Mon')).toContain('Monday');
    expect(suggest(plain, 'MON')).toContain('MONDAY');
    expect(suggest(plain, 'Hom')).toContain('Homework');
    expect(suggest(plain, 'TOM')).toContain('TOMORROW');
  });

  it('keeps lowercase except own words, I, weekdays and months', () => {
    expect(suggest(plain, 'hom')).toContain('homework');
    expect(suggest(plain, 'mon')).toContain('Monday');
    expect(suggest(plain, 'septe')).toContain('September');
    expect(suggest(plain, "i'")).toContain("I'm");
  });
});

describe('suggest: next-word predictions', () => {
  it('predicts from the built-in pairs', () => {
    expect(suggest(plain, '', 'next')).toEqual(['Monday', 'Tuesday', 'week']);
    expect(suggest(plain, '', 'due')).toEqual(['Friday', 'tomorrow', 'tonight']);
    expect(suggest(plain, '', 'this')).toEqual(['week', 'weekend', 'Friday']);
    expect(suggest(plain, '', 'office')).toEqual(['hours']);
    expect(suggest(plain, '', 'Due')).toEqual(['Friday', 'tomorrow', 'tonight']);
  });

  it('predicts weekdays after "on" and pm after an hour', () => {
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const out = suggest(plain, '', 'on');
    expect(out).toHaveLength(3);
    for (const d of out) expect(days).toContain(d);
    expect(suggest(plain, '', '3')[0]).toBe('pm');
  });

  it('learns pairs from the user’s own phrases', () => {
    expect(suggest(lex, '', 'with')[0]).toBe('Sam');
    expect(suggest(lex, '', 'at')[0]).toBe('Tatte');
  });

  it('returns nothing after an unknown word', () => {
    expect(suggest(plain, '', 'xylophone')).toEqual([]);
    expect(suggest(plain, '')).toEqual([]);
  });
});

describe('autocorrect', () => {
  it.each([
    ['teh', 'the'],
    ['tomorow', 'tomorrow'],
    ['tomrrow', 'tomorrow'],
    ['tommorow', 'tomorrow'],
    ['Tommorow', 'Tomorrow'],
    ['dont', "don't"],
    ['Dont', "Don't"],
    ['im', "I'm"],
    ['i', 'I'],
    ['cant', "can't"],
    ['didnt', "didn't"],
    ['exma', 'exam'],
    ['homwork', 'homework'],
    ['wednesay', 'Wednesday'],
    ['meetign', 'meeting'],
    ['assignmnet', 'assignment'],
    ['thr', 'the'],
    ['monday', 'Monday'],
  ])('%s → %s', (typed, fixed) => {
    expect(autocorrect(plain, typed)).toBe(fixed);
  });

  it('fixes ill and lets only at the start of a sentence', () => {
    expect(autocorrect(plain, 'ill')).toBe("I'll");
    expect(autocorrect(plain, 'ill', 'feeling')).toBeNull();
    expect(autocorrect(plain, 'lets', 'done.')).toBe("let's");
    expect(autocorrect(plain, 'lets', 'he')).toBeNull();
    expect(autocorrect(plain, 'id')).toBeNull();
  });

  it.each(['3pm', '11:59pm', 'cs3500', '3-4', 'hw', 'lab', 'the', 'am', 'pm', 'tues', 'w', 'x', 'McDonald', 'CS', 'Sam', 'fri', 'hom'])(
    'leaves %s alone',
    (typed) => {
      expect(autocorrect(plain, typed)).toBeNull();
    },
  );

  it('leaves own words alone', () => {
    expect(autocorrect(lex, 'Tatte')).toBeNull();
    expect(autocorrect(lex, 'tatte')).toBeNull();
    expect(autocorrect(lex, 'statics')).toBeNull();
  });

  it('leaves capitalized words mid-sentence alone', () => {
    expect(autocorrect(plain, 'Tatee', 'at')).toBeNull();
  });

  it('skips ambiguous typos and long words', () => {
    expect(autocorrect(plain, 'fone')).toBeNull();
    expect(autocorrect(plain, 'a'.repeat(21))).toBeNull();
  });

  it('stops correcting a word once it is kept', () => {
    const fresh = makeLexicon([]);
    expect(autocorrect(fresh, 'exma')).toBe('exam');
    keep(fresh, 'exma');
    expect(autocorrect(fresh, 'exma')).toBeNull();
    expect(suggest(fresh, 'exm')).toContain('exma');
  });
});

describe('nextLetterOdds', () => {
  const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

  it('is a distribution over a–z', () => {
    for (const p of ['', 't', 'th', 'tom', 'wed']) {
      const odds = nextLetterOdds(lex, p);
      expect(sum(odds)).toBeCloseTo(1, 6);
      for (const k of odds.keys()) expect(k).toMatch(/^[a-z]$/);
    }
  });

  it('favors likely letters', () => {
    const th = nextLetterOdds(plain, 'th');
    const best = [...th].sort((a, b) => b[1] - a[1])[0][0];
    expect(best).toBe('e');
    expect(nextLetterOdds(plain, 'tomo').get('r')).toBeCloseTo(1, 6);
    expect(nextLetterOdds(lex, 'tat').get('t')).toBeGreaterThan(0.5);
  });

  it('is empty when nothing matches', () => {
    expect(nextLetterOdds(plain, 'qzx').size).toBe(0);
  });
});

describe('performance', () => {
  const cpuMs = (since: NodeJS.CpuUsage) => {
    const { user, system } = process.cpuUsage(since);
    return (user + system) / 1000;
  };

  it('runs 200 suggest and autocorrect calls well under budget', () => {
    const inputs = ['t', 'to', 'tom', 'tomorow', 'teh', 'exma', 'homwork', 'wednesay', 'Mon', 'cs35', 'Tat', 'meetign', 'qzxj', 'assignmnet', 'lunc', 'dinn', 'fri', 'gym', 'thr', 'xylophon'];
    const start = process.cpuUsage();
    for (let i = 0; i < 200; i++) {
      const w = inputs[i % inputs.length];
      suggest(lex, w, 'with');
      autocorrect(lex, w, 'with');
    }
    expect(cpuMs(start)).toBeLessThan(200);
  });

  it('builds a lexicon quickly', () => {
    const start = process.cpuUsage();
    makeLexicon(Array.from({ length: 200 }, (_, i) => `Event number ${i} at Curry Student Center`));
    expect(cpuMs(start)).toBeLessThan(50);
  });
});
