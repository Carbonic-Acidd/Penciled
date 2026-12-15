import * as chrono from 'chrono-node';
import type { SyllabusExtraction } from '../../shared/syllabus.js';

const DAYS: [RegExp, number][] = [
  [/\bsun(day)?s?\b/i, 0], [/\bmon(day)?s?\b/i, 1], [/\btue(s|sday)?s?\b/i, 2], [/\bwed(nesday)?s?\b/i, 3],
  [/\bthu(r|rs|rsday)?s?\b/i, 4], [/\bfri(day)?s?\b/i, 5], [/\bsat(urday)?s?\b/i, 6],
];
const RANGE = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i;
const pad = (n: number) => String(n).padStart(2, '0');

function to24(h: number, m: number, meridiem: string): string {
  const hour = (h % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0);
  return `${pad(hour)}:${pad(m)}`;
}

/** "2:00-3:30pm" → ['14:00', '15:30']; "11-1pm" → ['11:00', '13:00']. */
export function timeRange(text: string): [string, string] | null {
  const m = text.match(RANGE);
  if (!m) return null;
  const [, h1, m1 = '0', mer1, h2, m2 = '0', mer2] = m;
  const end = to24(Number(h2), Number(m2), mer2);
  let start = to24(Number(h1), Number(m1), mer1 ?? mer2);
  if (!mer1 && start > end) start = to24(Number(h1), Number(m1), mer2 === 'pm' ? 'am' : 'pm');
  return [start, end];
}

function officeHours(lines: string[]): SyllabusExtraction['officeHours'] {
  const out: SyllabusExtraction['officeHours'] = [];
  lines.forEach((line, i) => {
    if (!/office\s+hours?/i.test(line)) return;
    const text = `${line} ${lines[i + 1] ?? ''}`; // details often continue on the next line
    const weekdays = DAYS.filter(([re]) => re.test(text)).map(([, d]) => d);
    const range = timeRange(text);
    if (!weekdays.length || !range) return;
    const loc = line.replace(RANGE, ' ').match(/\b(?:in|room|location:?)\s+([^,;()]+?)\s*(?:[,;(]|$)/i);
    out.push({ weekdays, startTime: range[0], endTime: range[1], location: loc ? loc[1].trim() : null });
  });
  return out;
}

function exams(lines: string[], reference: Date): SyllabusExtraction['exams'] {
  const out: SyllabusExtraction['exams'] = [];
  for (const line of lines) {
    if (!/\b(midterm|final|exam|test)\b/i.test(line) || /%/.test(line)) continue;
    const colon = line.indexOf(':');
    const head = colon > 0 && /\b(midterm|final|exam|test)\b/i.test(line.slice(0, colon)) ? line.slice(0, colon).trim() : null;
    const rest = head ? line.slice(colon + 1) : line;
    const result = chrono.parse(rest, reference, { forwardDate: true })[0];
    if (!result || !result.start.isCertain('day') || !result.start.isCertain('month')) continue;
    const s = result.start;
    const date = `${s.get('year')}-${pad(s.get('month')!)}-${pad(s.get('day')!)}`;
    const time = s.isCertain('hour') ? `${pad(s.get('hour')!)}:${pad(s.get('minute') ?? 0)}` : null;
    let durationMinutes: number | null = null;
    const stated = rest.match(/(\d+(?:\.\d+)?)\s*(minutes|mins?|hours?|hrs?)\b/i);
    if (stated) durationMinutes = Math.round(Number(stated[1]) * (/^h/i.test(stated[2]) ? 60 : 1));
    else if (result.end?.isCertain('hour')) durationMinutes = Math.round((result.end.date().getTime() - s.date().getTime()) / 60_000) || null;
    const keyword = line.match(/\b(midterm(?:\s+exam)?(?:\s*\d+)?|final exam|final|exam(?:\s*\d+)?|test(?:\s*\d+)?)\b/i)![0];
    const title = head ?? keyword[0].toUpperCase() + keyword.slice(1);
    if (!out.some((e) => e.date === date && e.title === title)) out.push({ title, date, time, durationMinutes });
  }
  return out;
}

/** Rule-based syllabus reading (used without a Gemini key). `termStart` anchors dates without a year. */
export function extractRule(text: string, termStart: string): SyllabusExtraction {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const [y, m, d] = termStart.split('-').map(Number);
  const reference = new Date(y, m - 1, d, 12);
  const teacherLine = text.match(/^\s*(?:instructor|professor|teacher|lecturer)\s*:\s*(.+)$/im)?.[1];
  const teacher = teacherLine?.split(/\s{2,}|\s[-|]\s|,|\s(?=\S+@)/)[0].trim() || null;
  return {
    teacher,
    teacherEmail: text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? null,
    teacherPhone: text.match(/\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/)?.[0] ?? null,
    officeHours: officeHours(lines),
    exams: exams(lines, reference),
  };
}
