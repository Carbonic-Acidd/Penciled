export function trackEdits<T extends object>(loaded: T) {
  const edited = new Set<keyof T>();
  return (row: T, together: (keyof T)[] = []): Partial<T> => {
    for (const key of Object.keys(row) as (keyof T)[]) if (JSON.stringify(row[key]) !== JSON.stringify(loaded[key])) edited.add(key);
    if (together.some((key) => edited.has(key))) together.forEach((key) => edited.add(key));
    const changes: Partial<T> = {};
    for (const key of edited) changes[key] = row[key];
    return changes;
  };
}
