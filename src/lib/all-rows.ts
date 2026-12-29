type Page<T> = { data: T[] | null; error: { message: string } | null; count: number | null };

const PAGE = 1000;

export async function allRows<T>(page: (from: number, to: number) => PromiseLike<Page<T>>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error, count } = await page(rows.length, rows.length + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (count !== null && rows.length >= count) return rows;
    if (count === null || !data?.length) throw new Error('Couldn’t load all of it. Try again.');
  }
}
