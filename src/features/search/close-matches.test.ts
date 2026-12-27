import { describe, expect, it } from 'vitest';
import { findEntries } from './close-matches';
import { buildEntries, matchEntries, type FindData } from './find-matches';

type ClassRow = FindData['classes'][number];
type Work = FindData['coursework'][number];
type EventRow = FindData['events'][number];

const math: ClassRow = { id: 'math', name: 'MATH 2331 Linear Algebra', location: 'Richards 300', color: '#16a34a', start_date: '2026-01-07', end_date: '2026-04-20', class_patterns: [] };
const work = (title: string, w: Partial<Work> = {}): Work => ({
  id: title, class_id: 'math', kind: 'assignment', title, due_at: '2026-03-20T03:59:00Z', duration_minutes: null, details: null, is_completed: false, ...w,
});
const event = (title: string, e: Partial<EventRow> = {}): EventRow => ({
  id: title, title, starts_at: '2026-03-20T18:00:00Z', duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null, timezone: null, color: null, location: null, notes: null, is_completed: false, ...e,
});

const entries = (data: Partial<FindData>) => buildEntries({ classes: [], coursework: [], events: [], completions: [], ...data }, { tz: 'America/New_York', now: new Date('2026-03-11T16:00:00Z'), view: 'month' });
const find = (query: string, data: Partial<FindData>) => findEntries(entries(data), query);
const titles = (query: string, data: Partial<FindData>) => find(query, data).found.map((e) => e.title);
const meant = (query: string, data: Partial<FindData>) => {
  const result = find(query, data);
  return result.kind === 'close' ? result.words.map((w) => w.meant ?? w.typed).join(' ') : null;
};

const homework = { classes: [math], coursework: [work('Problem set 9: eigenvalues'), work('Problem set 1')] };
const social = { events: [event('Barkada night'), event('Haircut'), event('Hair cut downtown'), event('Essay draft')] };

describe('exact matches win', () => {
  it('are returned exactly as before, with no guesses added', () => {
    const data = { events: [event('Barkada night'), event('Barkda reunion', { starts_at: '2027-01-01T18:00:00Z' })] };
    expect(find('barkda', data)).toEqual({ kind: 'exact', found: matchEntries(entries(data), 'barkda') });
    expect(titles('barkda', data)).toEqual(['Barkda reunion']);
  });

  it('counts an empty or punctuation-only query as finding nothing', () => {
    for (const query of ['', '  ', '??', ' - ']) expect(titles(query, social)).toEqual([]);
  });
});

describe('typos', () => {
  it('finds a word with a swap, a missing letter or an extra one', () => {
    expect(titles('eigenvlaues', homework)).toEqual(['Problem set 9: eigenvalues']);
    expect(titles('barkda', social)).toEqual(['Barkada night']);
    expect(titles('haircutt', social)).toEqual(['Haircut', 'Hair cut downtown']);
    expect(titles('esay', social)).toEqual(['Essay draft']);
  });

  it('finds a word still being typed', () => {
    expect(titles('eigenvla', homework)).toEqual(['Problem set 9: eigenvalues']);
    expect(titles('barkd', social)).toEqual(['Barkada night']);
  });

  it('counts a half-typed word at its cheapest, so results do not reshuffle mid-word', () => {
    const data = { events: [event('Eigenvalues'), event('Eigenvalues and eigenvectors', { starts_at: '2026-04-20T18:00:00Z' })] };
    for (const query of ['eigenvla', 'eigenvlau', 'eigenvlaue', 'eigenvlaues']) {
      expect(titles(query, data)).toEqual(['Eigenvalues', 'Eigenvalues and eigenvectors']);
      expect(meant(query, data)).toBe('Eigenvalues');
    }
  });

  it('forgives the first two letters swapped, but no other wrong first letter', () => {
    expect(titles('rpoblem set 1', homework)[0]).toBe('Problem set 1');
    expect(titles('abrkada', social)).toEqual(['Barkada night']);
    expect(titles('varkada', social)).toEqual([]);
  });

  it('leaves short words alone', () => {
    const events = [event('Lab'), event('Quiz'), event('Club fair'), event('Meeting')];
    for (const query of ['lap', 'quit', 'clib', 'mete', 'meat']) expect(titles(query, { events })).toEqual([]);
  });

  it('reaches the class name and the place', () => {
    expect(titles('algerba', homework)).toContain('MATH 2331 Linear Algebra');
    expect(titles('richrads', homework)).toEqual(['MATH 2331 Linear Algebra']);
    expect(titles('marnio', { events: [event('Practice', { location: 'Marino' })] })).toEqual(['Practice']);
  });

  it('does not guess from notes, where long text would be close to almost anything', () => {
    const events = [event('Dentist', { notes: 'bring the charger, your planner and the signed forms' })];
    for (const query of ['charged', 'planter', 'singed']) expect(titles(query, { events })).toEqual([]);
    expect(titles('dentsit charger', { events })).toEqual(['Dentist']);
  });

  it('needs every word', () => {
    expect(titles('barkda zebra', social)).toEqual([]);
  });
});

describe('numbers', () => {
  it('never match approximately', () => {
    expect(titles('problem set 8', homework)).toEqual([]);
    expect(titles('problme set 8', homework)).toEqual([]);
    expect(titles('2332', homework)).toEqual([]);
  });

  it('let the other words be typos', () => {
    expect(titles('problme set 9', homework)).toEqual(['Problem set 9: eigenvalues']);
  });
});

describe('punctuation around a number or a letter', () => {
  const dorm = { classes: [math], coursework: [work('Problem set 9'), work('Problem set 1'), work('Problem set 3')], events: [event('Homework 2', { location: 'Dodge 070' }), event('Homework 7')] };

  it('does not turn it into part of another number', () => {
    expect(titles('homework #7', dorm)).toEqual(['Homework 7']);
    expect(titles('problem set #3', dorm)).toEqual(['Problem set 3']);
    expect(titles('problme set 3', dorm)).toEqual(['Problem set 3']);
    expect(titles('problem set #4', dorm)).toEqual([]);
  });

  it('does not guess from one letter alone', () => {
    expect(titles('c#', { events: [event('Coffee club')] })).toEqual([]);
    expect(titles('a.', dorm)).toEqual([]);
    expect(titles('problme s', homework)).toEqual(['Problem set 9: eigenvalues', 'Problem set 1']);
  });
});

describe('guessing stays in bounds', () => {
  it('leaves five-letter words that only start alike apart', () => {
    const data = { events: [event('Shelter volunteering'), event('Planning night')] };
    for (const query of ['shelf', 'plane', 'plant']) expect(titles(query, data)).toEqual([]);
  });

  it('does not guess for a pasted page', () => {
    expect(find(`barkda ${'night '.repeat(400)}`, social)).toEqual({ kind: 'exact', found: [] });
    expect(titles('barkda nigt', social)).toEqual(['Barkada night']);
  });
});

describe('spacing', () => {
  it('joins and splits words', () => {
    expect(titles('problemset 9', homework)).toEqual(['Problem set 9: eigenvalues']);
    expect(titles('problem-set', homework)).toEqual(['Problem set 9: eigenvalues', 'Problem set 1']);
    expect(titles('eigen values', homework)).toEqual(['Problem set 9: eigenvalues']);
    expect(titles('eigen vlaues', homework)).toEqual(['Problem set 9: eigenvalues']);
    expect(titles('haircut', social)).toEqual(['Haircut']);
    expect(titles('haircut downtown', social)).toEqual(['Hair cut downtown']);
    expect(titles('hair cut', social)).toEqual(['Hair cut downtown', 'Haircut']);
    expect(titles('math2331', homework)).toContain('MATH 2331 Linear Algebra');
  });

  it('does not stretch a number through a joined word', () => {
    expect(titles('math233', homework)).toEqual([]);
  });
});

describe('order of guesses', () => {
  it('puts fewer edits first, then upcoming before past, each by nearest date', () => {
    const on = (title: string, starts_at: string) => event(title, { starts_at });
    const events = [
      on('Volunteeing far', '2026-03-12T17:00:00Z'),
      on('Volunteering june', '2026-06-01T17:00:00Z'),
      on('Volunteering yesterday', '2026-03-10T17:00:00Z'),
      on('Volunteering tomorrow', '2026-03-12T17:00:00Z'),
    ];
    expect(titles('volunteerign', { events })).toEqual(['Volunteering tomorrow', 'Volunteering june', 'Volunteering yesterday', 'Volunteeing far']);
  });
});

describe('what was guessed', () => {
  it('names the words as the best result writes them', () => {
    expect(meant('eigenvlaues', homework)).toBe('eigenvalues');
    expect(meant('eigenvla', homework)).toBe('eigenvalues');
    expect(meant('barkda', social)).toBe('Barkada');
    expect(meant('problemset 9', homework)).toBe('Problem set 9');
    expect(meant('problem-set', homework)).toBe('problem set');
    expect(meant('eigen vlaues', homework)).toBe('eigenvalues');
    expect(meant('barkda night', social)).toBe('Barkada night');
  });

  it('marks which words changed', () => {
    const result = find('Barkda NIGHT', social);
    expect(result.kind === 'close' && result.words).toEqual([{ typed: 'Barkda', meant: 'Barkada' }, { typed: 'NIGHT', meant: null }]);
  });

  it('is not claimed when nothing is close', () => {
    expect(find('chemistry', homework)).toEqual({ kind: 'exact', found: [] });
  });
});
