export function editDistance(a: string, b: string): number {
  const rows: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

export function isTypo(said: string, word: string): boolean {
  const shorter = Math.min(said.length, word.length);
  const budget = shorter >= 8 ? 2 : shorter >= 5 || (shorter === 4 && Math.max(said.length, word.length) >= 5) ? 1 : 0;
  if (!budget || said[0] !== word[0] || Math.abs(said.length - word.length) > budget) return false;
  return editDistance(said, word) <= budget;
}
