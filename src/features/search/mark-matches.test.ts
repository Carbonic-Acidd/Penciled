import { describe, expect, it, vi } from 'vitest';
import { explain, markMatches, snippet, type Piece } from './mark-matches';

const shown = (pieces: Piece[]) => pieces.map((p) => (p.marked ? `[${p.text}]` : p.text)).join('');
const mark = (text: string, query: string) => shown(markMatches([text], query)[0]);
const whole = (text: string) => new Set([...new Intl.Segmenter().segment(text)].flatMap((s) => [s.index, s.index + s.segment.length]));

describe('marking', () => {
  it('marks the original letters, accents and curly quotes included', () => {
    expect(mark('Café crawl', 'cafe')).toBe('[Café] crawl');
    expect(mark('Cafe\u0301 crawl', 'CAFE')).toBe('[Cafe\u0301] crawl');
    expect(mark('José’s party', 'jose\'s')).toBe('[José’s] party');
  });

  it('keeps places right after letters whose folded form is another length', () => {
    expect(mark('İİİ ß 🎉 pizza', 'pizza')).toBe('İİİ ß 🎉 [pizza]');
    expect(mark('İstanbul', 'ist')).toBe('[İst]anbul');
    expect(mark('Straße fest', 'straße')).toBe('[Straße] fest');
    expect(mark('ΟΔΟΣ 3', 'οδος')).toBe('[ΟΔΟΣ] 3');
  });

  it('never splits a character', () => {
    expect(mark('한글 👨‍👩‍👧 night', '👨')).toBe('한글 [👨‍👩‍👧] night');
    expect(mark('x 𝒜b', '𝒜')).toBe('x [𝒜]b');
  });

  it('merges words that overlap', () => {
    expect(mark('Problem set', 'pro problem')).toBe('[Problem] set');
    expect(mark('Problem set', 'prob blem')).toBe('[Problem] set');
  });

  it('marks inside a word only when the word starts nowhere in the row', () => {
    expect(mark('Ada has a banana', 'a')).toBe('[A]da has [a] banana');
    expect(markMatches(['Banana', 'Next, apple'], 'a').map(shown)).toEqual(['Banana', 'Next, [a]pple']);
    expect(mark('Department', 'art')).toBe('Dep[art]ment');
  });

  it('marks nothing for an empty query or a bare accent', () => {
    expect(mark('Dentist', '  ')).toBe('Dentist');
    expect(mark('Dentist', '\u0301')).toBe('Dentist');
  });

  it('always joins back to the original string', () => {
    const bits = ['a', 'E', 'é', 'e\u0301', '\u0301', 'ß', 'İ', 'Σ', 'ς', '’', '\'', ' ', '\n', '\r\n', '🎉', '👨‍👩‍👧', '🇺🇸', '한', 'ﬁ', '.', '-', '1'];
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const text = (most: number) => Array.from({ length: random(most) }, () => bits[random(bits.length)]).join('');
    for (let i = 0; i < 3000; i++) {
      const original = text(30);
      const query = text(8);
      const pieces = markMatches([original], query)[0];
      expect(pieces.map((p) => p.text).join(''), `${JSON.stringify(original)} ${JSON.stringify(query)}`).toBe(original);
      const edges = whole(original);
      let at = 0;
      for (const piece of pieces) expect(edges.has((at += piece.text.length))).toBe(true);
    }
  });
});

describe('snippet', () => {
  it('keeps a short note whole, on one line', () => {
    expect(snippet(['Bring  a\n\ncafé   card'], ['cafe'])).toBe('Bring a café card');
  });

  it('cuts a long note around the first hit, at word boundaries', () => {
    const note = 'Read chapters one through four before lab and then bring the signed safety form to the front desk on Monday morning please';
    expect(snippet([note], ['safety'])).toBe('…bring the signed safety form to the front desk on…');
  });

  it('cuts through a long link instead of losing the hit', () => {
    const link = `https://example.edu/${'x'.repeat(80)}/syllabus/${'y'.repeat(80)}`;
    const line = snippet([link], ['syllabus'])!;
    expect(line).toMatch(/^…x+\/syllabus\/y+…$/);
    expect(line.length).toBeLessThan(60);
  });

  it('reads only the word it hit, so a long note does not slow typing', () => {
    const segment = vi.spyOn(Intl.Segmenter.prototype, 'segment');
    expect(snippet([`${'word '.repeat(5000)}café tables`], ['cafe'])).toBe('…word word word word café tables');
    const read = segment.mock.calls.map(([text]) => text);
    segment.mockRestore();
    expect(read).toEqual(['café']);
  });

  it('prefers a hit that starts a word, in whichever part it is', () => {
    expect(snippet(['Department', 'Modern art room'], ['art'])).toBe('Modern art room');
    expect(snippet(['Snell 033'], ['art'])).toBeNull();
  });
});

describe('why a row is there', () => {
  const entry = { title: 'Problem set 9', detail: 'Due Thu, Apr 2, 11:59pm, Linear Algebra', tail: 'Linear Algebra', hidden: ['Pick a café'] };
  const why = (query: string) => explain(entry, query);

  it('adds the hidden line only when a word is not on the row', () => {
    expect(why('problem linear').hidden).toBeNull();
    const found = why('linear cafe');
    expect(shown(found.detail)).toBe('Due Thu, Apr 2, 11:59pm, [Linear] Algebra');
    expect(shown(found.hidden!)).toBe('Pick a [café]');
  });

  it('never marks the date, which is not searched', () => {
    const found = explain({ ...entry, hidden: ['April fools'] }, 'apr');
    expect(shown(found.detail)).toBe(entry.detail);
    expect(shown(found.hidden!)).toBe('[Apr]il fools');
  });
});
