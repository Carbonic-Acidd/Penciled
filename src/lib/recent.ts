// Items changed in this tab a moment ago, so lists animate them once when they next render
// ("fresh": just added, gets the highlighter; "struck": just marked done, its strike-through draws in).
// Plain module state: the mark only has to outlive the reload that follows the change.
type Kind = 'fresh' | 'struck';
const marks = new Map<string, number>();

export function markRecent(kind: Kind, id: string): void {
  marks.set(`${kind}:${id}`, Date.now());
}

export function isRecent(kind: Kind, id: string, ms = 3000): boolean {
  return Date.now() - (marks.get(`${kind}:${id}`) ?? 0) < ms;
}
