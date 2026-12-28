export function emptyDayTimes(date: string, today: string, now: string) {
  if (date !== today) return { start: '12:00', end: '13:00' };
  const hour = Math.min(Number(now.slice(0, 2)) + 1, 23);
  const at = (h: number) => `${String(h).padStart(2, '0')}:00`;
  return { start: at(hour), end: hour === 23 ? '23:59' : at(hour + 1) };
}
