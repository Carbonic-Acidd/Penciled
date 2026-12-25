export function finishedLast(before: string[] | undefined, now: string[], markedDone: (id: string) => boolean): boolean {
  return !!before?.length && !now.length && before.every(markedDone);
}
