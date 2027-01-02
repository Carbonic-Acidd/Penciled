import { describe, expect, it } from 'vitest';
import { dateRange } from '../../../shared/time';
import { fillDay, weekSegments } from './month-spans';

const week = dateRange('2027-01-10', '2027-01-16');
const x = { key: 'x' };
const span = (key: string, first: string, last: string) => ({ item: { key }, first, last });
const rows = (segments: ReturnType<typeof weekSegments<{ key: string }>>) => week.map((d) => Array.from(segments.get(d)!, (s) => s?.item.key ?? '-').join(' '));

describe('weekSegments', () => {
  it('keeps each span in one row on every day it covers, and reuses a row once it is free', () => {
    const segments = weekSegments(week, [span('b', '2027-01-12', '2027-01-15'), span('a', '2027-01-11', '2027-01-13'), span('c', '2027-01-14', '2027-01-16')]);
    expect(rows(segments)).toEqual(['', 'a', 'a b', 'a b', 'c b', 'c b', 'c']);
  });

  it('breaks at the week’s edges, with one head per week and the edges it carries over marked', () => {
    const trip = span('trip', '2027-01-08', '2027-01-19');
    const here = weekSegments(week, [trip]);
    expect(week.filter((d) => here.get(d)![0]!.head)).toEqual(['2027-01-10']);
    expect(here.get('2027-01-10')![0]).toMatchObject({ days: 7, before: true, after: true });
    const next = weekSegments(dateRange('2027-01-17', '2027-01-23'), [trip]);
    expect(next.get('2027-01-17')![0]).toMatchObject({ head: true, days: 3, before: true, after: false });
    expect(next.get('2027-01-20')).toEqual([]);
  });
});

describe('fillDay', () => {
  const segments = weekSegments(week, [span('a', '2027-01-10', '2027-01-11'), span('b', '2027-01-11', '2027-01-12')]);

  it('puts other items in the free rows, keeping a gap above a span', () => {
    expect(fillDay(segments.get('2027-01-12')!, [], 4).slots.map((s) => s.kind)).toEqual(['gap', 'span']);
    expect(fillDay(segments.get('2027-01-12')!, [x, x], 4).slots.map((s) => s.kind)).toEqual(['item', 'span', 'item']);
  });

  it('counts every item and span that has no row', () => {
    expect(fillDay(segments.get('2027-01-11')!, [x, x, x], 4).more).toBe(1);
    expect(fillDay(segments.get('2027-01-11')!, [x], 1).more).toBe(2);
  });
});
