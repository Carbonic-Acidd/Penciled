import { describe, expect, it } from 'vitest';
import { matchNotes, mixNotes, PER_TAB } from './find-notes';

const tab = (body: string, t: { id?: string; name?: string; color?: string | null } = {}) => ({ id: 'a', name: 'Gym', color: null, body, ...t });
const titles = (query: string, body: string) => matchNotes([tab(body)], query).map((n) => n.title);

describe('matching note lines', () => {
  it('finds one result per matching line, ignoring case and accents', () => {
    expect(titles('LOCKER', 'towel\nLocker 214\ncombo 3-9\nlöcker key')).toEqual(['Locker 214', 'löcker key']);
  });

  it('takes words from one line and the tab name together, never from two lines', () => {
    expect(titles('gym locker', 'locker 214')).toEqual(['locker 214']);
    expect(titles('locker combo', 'locker 214\ncombo 3-9')).toEqual([]);
  });

  it('puts matches at the start of a word before matches inside one', () => {
    const tabs = [tab('padlock\nbike lock', {}), tab('lock the door', { id: 'b', name: 'Home' })];
    expect(matchNotes(tabs, 'lock').map((n) => n.title)).toEqual(['bike lock', 'lock the door', 'padlock']);
  });

  it('finds a tab once when only its name matches', () => {
    expect(matchNotes([tab('towel\nshoes', { color: '#84b4dc' })], 'gym')).toEqual([
      { key: 'note:a', tabId: 'a', title: 'Gym', detail: 'Note', color: '#84b4dc', line: null, inside: false },
    ]);
  });

  it('leaves the name out when a line under it matches', () => {
    expect(titles('gym', 'gym bag\ntowel')).toEqual(['gym bag']);
  });

  it('says which line, and the note it is in', () => {
    expect(matchNotes([tab('towel\n- locker 214')], 'locker')).toEqual([
      { key: 'note:a:1', tabId: 'a', title: 'locker 214', detail: 'Gym', color: 'var(--rule)', line: { index: 1, text: '- locker 214' }, inside: false },
    ]);
  });

  it('hides list and check markers, and never matches them', () => {
    const body = '- towel\n* towel\n• towel';
    expect(titles('towel', body)).toEqual(['towel', 'towel', 'towel']);
    expect(titles('towel', '☐\u2002towel\n  ☒ towel\n✓ towel')).toEqual(['towel', 'towel', 'towel']);
    expect(titles('towel', '12. towel\n3) towel\n- ☐\u2002towel')).toEqual(['towel', 'towel', 'towel']);
    expect(titles('12', '12. towel')).toEqual([]);
    expect(titles('2026', '2026. A year')).toEqual(['2026. A year']);
  });

  it(`shows at most ${PER_TAB} lines of a note and says how many are left`, () => {
    const found = matchNotes([tab('milk 1\nmilk 2\nmilk 3\nmilk 4\nmilk 5')], 'milk');
    expect(found.map((n) => n.title)).toEqual(['milk 1', 'milk 2', 'milk 3']);
    expect(found.map((n) => n.detail)).toEqual(['Gym', 'Gym', 'Gym, 2 more lines']);
    expect(matchNotes([tab('milk 1\nmilk 2\nmilk 3\nmilk 4')], 'milk')[2].detail).toBe('Gym, 1 more line');
  });

  it('starts a long line near the match', () => {
    const line = `${'word '.repeat(30)}locker 214`;
    const [title] = titles('locker', line);
    expect(title).toMatch(/^…(word ){1,8}locker 214$/);
    expect(titles('locker', `${'x'.repeat(50)}\tlocker combo`)).toEqual(['…locker combo']);
    expect(titles('locker', `${'x'.repeat(50)}\u00a0locker combo`)).toEqual(['…locker combo']);
    expect(titles('locker', `${'x'.repeat(60)}locker combo`)[0]).toContain('locker combo');
  });

  it('finds nothing for an empty query or an empty note', () => {
    expect(titles(' ', 'locker')).toEqual([]);
    expect(matchNotes([tab('')], 'locker')).toEqual([]);
  });
});

describe('one list', () => {
  const entry = (title: string, past: boolean, inside: boolean) => ({
    id: title, key: title, href: '', title, detail: '', color: '', done: false, at: 0, past, text: '', tail: '', hidden: [], inside,
  });

  it('puts notes after what is coming up and before what is past, with looser matches last', () => {
    const entries = [entry('soon', false, false), entry('later', false, false), entry('past', true, false), entry('soon, inside', false, true), entry('past, inside', true, true)];
    const notes = matchNotes([tab('lock\npadlock')], 'lock');
    expect(mixNotes(entries, notes).map((row) => `${row.kind}: ${row.hit.title}`)).toEqual([
      'entry: soon', 'entry: later', 'note: lock', 'entry: past', 'entry: soon, inside', 'note: padlock', 'entry: past, inside',
    ]);
  });
});
