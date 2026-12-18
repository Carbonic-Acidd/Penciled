import * as chrono from 'chrono-node';
import type { ClassDraft, SyllabusExtraction } from '../../shared/syllabus.js';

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

type OfficeHours = SyllabusExtraction['officeHours'];

/**
 * One entry per time slot: entries with the same start, end and location merge into one with all their weekdays
 * (Gemini often lists "Mon 2-3:30" and "Wed 2-3:30" separately). Then drops slots whose weekdays the class already
 * has at that start time. `existing` is class_patterns rows (start_time may be HH:MM:SS).
 */
export function mergeOfficeHours(found: OfficeHours, existing: { weekdays: number[]; start_time: string }[] = []): OfficeHours {
  const merged: OfficeHours = [];
  for (const oh of found) {
    const same = merged.find((m) => m.startTime === oh.startTime && m.endTime === oh.endTime && (m.location ?? '') === (oh.location ?? ''));
    if (same) same.weekdays = [...new Set([...same.weekdays, ...oh.weekdays])].sort((a, b) => a - b);
    else merged.push({ ...oh, weekdays: [...new Set(oh.weekdays)].sort((a, b) => a - b) });
  }
  return merged.filter((m) => {
    const covered = existing.filter((e) => e.start_time.slice(0, 5) === m.startTime).flatMap((e) => e.weekdays);
    return !m.weekdays.every((d) => covered.includes(d));
  });
}

function officeHours(lines: string[]): OfficeHours {
  const out: OfficeHours = [];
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

const EXAM_WORD = /\b(midterm|exam|test)\b/i;
const COURSEWORK = /\b(homework|hw|assignment|problem set|pset|paper|essay|lab report|quiz|project|presentation|proposal)\b(?:\s*#?\d+)?/i;
const ymdOf = (s: chrono.ParsedComponents) => `${s.get('year')}-${pad(s.get('month')!)}-${pad(s.get('day')!)}`;
const hhmmOf = (s: chrono.ParsedComponents) => (s.isCertain('hour') ? `${pad(s.get('hour')!)}:${pad(s.get('minute') ?? 0)}` : null);

function exams(lines: string[], reference: Date): SyllabusExtraction['exams'] {
  const out: SyllabusExtraction['exams'] = [];
  for (const line of lines) {
    if (!/\b(midterm|final|exam|test)\b/i.test(line) || /%/.test(line)) continue;
    if (COURSEWORK.test(line) && !EXAM_WORD.test(line)) continue; // "Final project" is coursework

    const colon = line.indexOf(':');
    const head = colon > 0 && /\b(midterm|final|exam|test)\b/i.test(line.slice(0, colon)) ? line.slice(0, colon).trim() : null;
    const rest = head ? line.slice(colon + 1) : line;
    const result = chrono.parse(rest, reference, { forwardDate: true })[0];
    if (!result || !result.start.isCertain('day') || !result.start.isCertain('month')) continue;
    const s = result.start;
    const date = ymdOf(s);
    const time = hhmmOf(s);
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

/** Dated non-exam work: "Homework 3: due Feb 5 at 11:59pm", "Quiz 2 on March 4". The first keyword picks the kind. */
function coursework(lines: string[], reference: Date): SyllabusExtraction['coursework'] {
  const out: SyllabusExtraction['coursework'] = [];
  for (const line of lines) {
    const keyword = line.match(COURSEWORK);
    if (!keyword || EXAM_WORD.test(line) || /%/.test(line)) continue;
    const colon = line.indexOf(':');
    const head = colon > 0 && COURSEWORK.test(line.slice(0, colon)) ? line.slice(0, colon).trim() : null;
    const rest = head ? line.slice(colon + 1) : line.replace(keyword[0], ' '); // keep "Homework 3"'s number out of the date
    const result = chrono.parse(rest, reference, { forwardDate: true })[0];
    if (!result || !result.start.isCertain('day') || !result.start.isCertain('month')) continue;
    const word = keyword[1].toLowerCase();
    const kind = word === 'quiz' ? 'quiz' : /^(project|presentation|proposal)$/.test(word) ? 'project' : 'assignment';
    const title = head ?? keyword[0][0].toUpperCase() + keyword[0].slice(1);
    const date = ymdOf(result.start);
    if (!out.some((c) => c.date === date && c.title === title)) out.push({ title, kind, date, time: hhmmOf(result.start) });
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
    coursework: coursework(lines, reference),
  };
}

type Weekly = ClassDraft['meetings'][number];
const COMPACT_DAYS: Record<string, number> = { M: 1, T: 2, W: 3, R: 4, F: 5 };
const MEETING_WORD = /\b(lectures?|class(?:es)?|meets?|meeting|labs?|recitations?|sections?)\b/i;
const ROOM = /\b(?:in|room|location:?)\s+([^,;()]+?)\s*(?:[,;(]|$)/i;

/** Weekdays named in full or short ("Mondays", "Tue") or as registrar letters ("MWF", "TR"). */
function weekdaysIn(text: string): number[] {
  const named = DAYS.filter(([re]) => re.test(text)).map(([, d]) => d);
  if (named.length) return named;
  const letters = text.match(/\b([MTWRF]{2,5})\b/)?.[1];
  return letters ? [...new Set([...letters].map((c) => COMPACT_DAYS[c]))].sort((a, b) => a - b) : [];
}

// Section labels: "Section 01", "Sec. 2", "Sec02", "Section R1", "Section A" (a capital letter), "CRN 34567", "CRN: 34567".
const LABELS = [
  /\b(section|sec(?![a-z])\.?)\s*#?\s*([a-z]?\d{1,3}[a-z]?)\b/gi,
  /\b([Ss]ection|SECTION|[Ss]ec\.?|SEC\.?)\s+([A-Z])\b/g,
  /\b(CRN)\s*:?\s*#?\s*(\d{5})\b/gi,
];
const KIND = /\b(lecture|recitation|lab)s?\b/i;
// What may come before a section label on its line: a course code, a kind of meeting, punctuation ("PHYS 1151 Lecture (Sec 02)").
const LEAD = /\b[A-Z]{2,5}\s?\d{4}[A-Z]?\b|\b(?:lecture|recitation|lab|class|discussion|seminar|studio)s?\b|[^a-z0-9]/gi;
const OFFICE_HOURS = /office\s+hours?/i;
const NOT_A_SECTION = /office\s+hours?|\b(?:midterms?|finals?|exams?|tests?|quiz(?:zes)?|due)\b/i;

/** The line's first section label ("Sec. 2", "CRN 34567"), when it opens the line (after at most a course code and a kind of meeting). */
function sectionLabel(line: string): string | null {
  const first = LABELS.flatMap((re) => [...line.matchAll(re)]).sort((a, b) => a.index - b.index)[0];
  if (!first || line.slice(0, first.index).replace(LEAD, '') !== '') return null;
  return `${first[1].replace(/\s+/g, '')} ${first[2]}`;
}
const withoutLabels = (line: string) => LABELS.reduce((text, re) => text.replace(re, ' '), line);

/** A meeting on this line: weekdays and a time range, plus "in <room>". Labels are left out first so "Sec. 2" isn't read as a day or room. */
function meetingIn(line: string): Weekly | null {
  const range = timeRange(line);
  const rest = withoutLabels(line).replace(RANGE, ' ');
  const weekdays = weekdaysIn(rest);
  if (!range || !weekdays.length) return null;
  const room = rest.match(ROOM);
  return { weekdays, startTime: range[0], endTime: range[1], location: room ? room[1].trim() : null };
}

const kindIn = (text: string) => {
  const word = text.match(KIND)?.[1];
  return word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : null;
};

/**
 * "Lectures: MWF 10:30-11:35am in Snell Library 108" → one weekly meeting every student attends. A meeting line that
 * opens with a section label ("Section 01: MWF 9:15-10:20am", "CRN 34567 TR 1:35-3:15pm"), or a line holding only a
 * label followed by the meeting on the next line, is a section instead. `group` is the kind of meeting ("Lecture",
 * "Recitation", "Lab") only when the sections mix kinds. Office-hours lines are skipped; a labelled exam or due-date
 * line is not a section.
 * Sections are returned as found; the caller folds lone ones into meetings (foldSections).
 */
function meetings(lines: string[]): Pick<ClassDraft, 'meetings' | 'sections'> {
  const out: Weekly[] = [];
  const found: { kind: string | null; label: string; meeting: Weekly }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (OFFICE_HOURS.test(line)) continue;
    const label = sectionLabel(line);
    if (label) {
      if (NOT_A_SECTION.test(line)) continue;
      const same = meetingIn(line);
      if (same) {
        found.push({ kind: kindIn(line), label, meeting: same });
        continue;
      }
      const next = lines[i + 1] ?? '';
      const onlyLabel = withoutLabels(line).replace(LEAD, '') === '';
      const below = onlyLabel && !NOT_A_SECTION.test(next) && !sectionLabel(next) ? meetingIn(next) : null;
      if (below) {
        found.push({ kind: kindIn(line) ?? kindIn(next), label, meeting: below });
        i++;
      }
      continue;
    }
    const meeting = MEETING_WORD.test(line) ? meetingIn(line) : null;
    if (meeting) out.push(meeting);
  }
  const mixed = new Set(found.map((f) => f.kind).filter(Boolean)).size > 1;
  const sections: ClassDraft['sections'] = [];
  for (const { kind, label, meeting } of found) {
    const group = mixed ? kind : null;
    const same = sections.find((s) => s.group === group && s.label === label);
    if (same) same.meetings.push(meeting); // the same section listed again, e.g. its lab
    else sections.push({ group, label, meetings: [meeting] });
  }
  return { meetings: out, sections };
}

/** "PHYS 1151 Physics for Engineering - Spring 2027" → "PHYS 1151 Physics for Engineering"; null without a course code near the top. */
function className(lines: string[]): string | null {
  for (const line of lines.slice(0, 8)) {
    const m = line.match(/\b([A-Z]{2,5})\s?(\d{4}[A-Z]?)\b/);
    if (!m) continue;
    const title = line.slice(m.index! + m[0].length).replace(/^\s*[-–—:|]\s*/, '').replace(/\s*[-–—|(,]?\s*\b(spring|summer|fall|winter|autumn)\b.*$/i, '').trim();
    return `${m[1]} ${m[2]}${title ? ` ${title}` : ''}`;
  }
  return null;
}

/** Rule-based reading of the class itself (used without a Gemini key). Term dates, color and folding sections are left to the caller. */
export function extractClassRule(text: string, termStart: string): Omit<ClassDraft, 'color' | 'datesFitted'> {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const found = extractRule(text, termStart);
  const { meetings: meets, sections } = meetings(lines);
  const location = text.match(/^\s*(?:location|room|classroom)\s*:\s*(.+)$/im)?.[1].trim() ?? meets.find((m) => m.location)?.location ?? null;
  return {
    name: className(lines), location, startDate: null, endDate: null, meetings: meets, sections,
    teacher: found.teacher, teacherEmail: found.teacherEmail, teacherPhone: found.teacherPhone, officeHours: mergeOfficeHours(found.officeHours),
  };
}
