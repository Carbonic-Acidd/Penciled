export type Span<T> = { item: T; first: string; last: string };
export type Segment<T> = Span<T> & { head: boolean; days: number; before: boolean; after: boolean };
export type Slot<T> = { kind: 'span'; segment: Segment<T> } | { kind: 'item'; item: T } | { kind: 'gap' };

export function weekSegments<T extends { key: string }>(week: string[], spans: Span<T>[]): Map<string, (Segment<T> | undefined)[]> {
  const from = week[0];
  const to = week[week.length - 1];
  const days = new Map(week.map((d) => [d, new Array<Segment<T> | undefined>()]));
  const inWeek = spans
    .filter((s) => s.first <= to && s.last >= from)
    .sort((a, b) => a.first.localeCompare(b.first) || b.last.localeCompare(a.last) || a.item.key.localeCompare(b.item.key));
  const ends: string[] = [];
  for (const span of inWeek) {
    const covered = week.filter((d) => d >= span.first && d <= span.last);
    const free = ends.findIndex((end) => end < covered[0]);
    const row = free < 0 ? ends.length : free;
    ends[row] = covered[covered.length - 1];
    for (const d of covered) {
      days.get(d)![row] = { ...span, head: d === covered[0], days: covered.length, before: span.first < from, after: span.last > to };
    }
  }
  return days;
}

export function fillDay<T>(spans: (Segment<T> | undefined)[], rest: T[], max: number): { slots: Slot<T>[]; more: number } {
  let next = 0;
  const slots = Array.from({ length: max }, (_, row): Slot<T> => {
    const segment = spans[row];
    if (segment) return { kind: 'span', segment };
    return next < rest.length ? { kind: 'item', item: rest[next++] } : { kind: 'gap' };
  });
  while (slots.length && slots[slots.length - 1].kind === 'gap') slots.pop();
  return { slots, more: rest.length - next + spans.slice(max).filter(Boolean).length };
}
