import * as chrono from 'chrono-node';
import type { ClassDraft, SyllabusExtraction } from '../../shared/syllabus.js';
import { pad } from '../../shared/time.js';

const DAYS: [RegExp, number][] = [
  [/\bsun(day)?s?\b/i, 0], [/\bmon(day)?s?\b/i, 1], [/\btue(s|sday)?s?\b/i, 2], [/\bwed(nesday)?s?\b/i, 3],
  [/\bthu(r|rs|rsday)?s?\b/i, 4], [/\bfri(day)?s?\b/i, 5], [/\bsat(urday)?s?\b/i, 6],
];
const RANGE = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i;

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

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const NUMBER = `(?:\\s*\\d+(?![\\d/])(?!\\s+${MONTH}(?![a-z.])(?!\\s*\\d{1,2}(?![\\d:]))))?`;
const EXAM_NAME = new RegExp(`\\b(?:midterm(?:\\s+exam)?${NUMBER}|final exam|final|exam${NUMBER}|test${NUMBER})\\b`, 'i');
const LABEL_COLON = /:(?!(?<=\d:)\d\d(?![\d/]))/;
const EXAM_WORD = /\b(midterm|exam|test)\b/i;
const COURSEWORK = /\b(homework|hw|assignment|problem set|pset|paper|essay|lab report|quiz|project|presentation|proposal)\b(?:\s*#?\d+)?/i;
const ymdOf = (s: chrono.ParsedComponents) => `${s.get('year')}-${pad(s.get('month')!)}-${pad(s.get('day')!)}`;
const hhmmOf = (s: chrono.ParsedComponents) => (s.isCertain('hour') ? `${pad(s.get('hour')!)}:${pad(s.get('minute') ?? 0)}` : null);

function exams(lines: string[], reference: Date, mine: (line: string) => boolean): SyllabusExtraction['exams'] {
  const out: SyllabusExtraction['exams'] = [];
  for (const line of lines) {
    if (!/\b(midterm|final|exam|test)\b/i.test(line) || /%/.test(line) || !mine(line)) continue;
    if (COURSEWORK.test(line) && !EXAM_WORD.test(line)) continue; // "Final project" is coursework

    const colon = line.search(LABEL_COLON);
    const head = colon > 0 && /\b(midterm|final|exam|test)\b/i.test(line.slice(0, colon)) ? line.slice(0, colon).trim() : null;
    const keyword = line.match(EXAM_NAME)![0];
    const rest = head ? line.slice(colon + 1) : line.replace(keyword, ' ');
    const result = chrono.parse(rest, reference, { forwardDate: true })[0];
    if (!result || !result.start.isCertain('day') || !result.start.isCertain('month')) continue;
    const s = result.start;
    const date = ymdOf(s);
    const time = hhmmOf(s);
    let durationMinutes: number | null = null;
    const stated = rest.match(/(\d+(?:\.\d+)?)\s*(minutes|mins?|hours?|hrs?)\b/i);
    if (stated) durationMinutes = Math.round(Number(stated[1]) * (/^h/i.test(stated[2]) ? 60 : 1));
    else if (result.end?.isCertain('hour')) durationMinutes = Math.round((result.end.date().getTime() - s.date().getTime()) / 60_000) || null;
    const title = head ?? keyword[0].toUpperCase() + keyword.slice(1);
    if (!out.some((e) => e.date === date && e.title === title)) out.push({ title, date, time, durationMinutes });
  }
  return out;
}

/** Dated non-exam work: "Homework 3: due Feb 5 at 11:59pm", "Quiz 2 on March 4". The first keyword picks the kind. */
function coursework(lines: string[], reference: Date, mine: (line: string) => boolean): SyllabusExtraction['coursework'] {
  const out: SyllabusExtraction['coursework'] = [];
  for (const line of lines) {
    const keyword = line.match(COURSEWORK);
    if (!keyword || EXAM_WORD.test(line) || /%/.test(line) || !mine(line)) continue;
    const colon = line.search(LABEL_COLON);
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

/**
 * Whether a dated line is for the picked section(s) (`section`, as POST /api/syllabus gets it): true unless the line
 * names one of this syllabus's sections (`known`, label keys) and none of the picked ones ("Sec 01 Final Exam",
 * "Midterm (Section 02)"). Other labels ("Section 7 exercises", a textbook section) never filter, so with no sections
 * found nothing is skipped. "All sections" is for everyone.
 */
function forSection(section: string | undefined, known: Set<string>): (line: string) => boolean {
  if (!section || !known.size) return () => true;
  const picked = new Set(labelsIn(section).map((l) => l.key));
  // A bare id at the end of a pick ("Recitation R05", from a Gemini label) counts too.
  for (const part of section.split(',')) {
    const id = part.trim().split(/\s+/).pop() ?? '';
    if (/^[a-z]?\d{1,3}[a-z]?$/i.test(id) || /^[A-Z]$/.test(id)) picked.add(labelKey('section', id));
  }
  if (!picked.size) return () => true;
  return (line) => {
    const keys = labelsIn(line).map((l) => l.key).filter((k) => known.has(k));
    return !keys.length || /\ball\s+sections\b/i.test(line) || keys.some((k) => picked.has(k));
  };
}

/**
 * Rule-based syllabus reading (used without a Gemini key). `termStart` anchors dates without a year. `section`: the
 * picked section(s); exam and due-date lines naming only other sections are skipped.
 */
export function extractRule(text: string, termStart: string, section?: string): SyllabusExtraction {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const [y, m, d] = termStart.split('-').map(Number);
  const reference = new Date(y, m - 1, d, 12);
  const teacherLine = text.match(/^\s*(?:instructor|professor|teacher|lecturer)\s*:\s*(.+)$/im)?.[1];
  const teacher = teacherLine?.split(/\s{2,}|\s[-|]\s|,|\s(?=\S+@)/)[0].trim() || null;
  const known = section ? new Set(meetings(lines).sections.flatMap((s) => labelsIn(s.label).slice(0, 1).map((l) => l.key))) : new Set<string>();
  const mine = forSection(section, known);
  return {
    teacher,
    teacherEmail: text.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/)?.[0] ?? null,
    teacherPhone: text.match(/\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/)?.[0] ?? null,
    officeHours: officeHours(lines),
    exams: exams(lines, reference, mine),
    coursework: coursework(lines, reference, mine),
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
// Not "Section 4.2" (a textbook section).
const LABELS = [
  /\b(section|sec(?![a-z])\.?)\s*#?\s*([a-z]?\d{1,3}[a-z]?)\b(?!\.\d)/gi,
  /\b([Ss]ection|SECTION|[Ss]ec\.?|SEC\.?)\s+([A-Z])\b/g,
  /\b(CRN)\s*:?\s*#?\s*(\d{5})\b/gi,
];
const KIND = /\b(lecture|recitation|lab)s?\b/i;
// What may come before a section label on its line: a course code, a kind of meeting, punctuation ("PHYS 1151 Lecture (Sec 02)").
const LEAD = /\b[A-Z]{2,5}\s?\d{4}[A-Z]?\b|\b(?:lecture|recitation|lab|class|discussion|seminar|studio)s?\b|[^a-z0-9]/gi;
const OFFICE_HOURS = /office\s+hours?/i;
const DUE_WORD = /\b(?:midterms?|finals?|exams?|tests?|quiz(?:zes)?|due)\b/i;
// A calendar date: "February 18", "Feb. 18th", "18 Feb", "2/18".
const DATED = new RegExp(`\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b|\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}(?![a-z])|\\b\\d{1,2}/\\d{1,2}\\b`, 'i');
const PLURAL_DAY = /\b(?:sun|mon|tues|wednes|thurs|fri|satur)days\b/i;
/**
 * An exam or due date ("Midterm 1: Thursday, February 18, 7-9pm (all sections)"), not a weekly meeting; "exams in
 * class" alone doesn't count. A weekly pattern (registrar letters, two or more weekdays, or "Fridays") with the exam or
 * due word only after its time is a meeting with an aside ("Recitation: Fridays 2:50-3:55pm; quizzes start Jan 17").
 */
function datedItem(line: string): boolean {
  if (!DUE_WORD.test(line) || !DATED.test(line)) return false;
  const text = withoutLabels(line);
  const weekly = /\b[MTWRF]{2,5}\b/.test(text) || DAYS.filter(([re]) => re.test(text)).length > 1 || PLURAL_DAY.test(text);
  const time = text.search(RANGE);
  return !(weekly && time >= 0 && text.search(DUE_WORD) > time);
}

/** "Section 01" = "Sec 1" = "section 1" → "1"; "Section R01" → "r1"; "CRN 34567" → "crn:34567". */
const labelKey = (word: string, id: string) => (/^crn$/i.test(word) ? `crn:${id}` : id.toLowerCase().replace(/^([a-z]?)0+(?=\d)/, '$1'));

/** The section labels in a line, in order. A reference ("Section 3 of the handbook") isn't one. */
function labelsIn(line: string): { label: string; key: string; index: number }[] {
  return LABELS.flatMap((re) => [...line.matchAll(re)])
    .filter((m) => !/^\s*of\b/i.test(line.slice(m.index + m[0].length)))
    .sort((a, b) => a.index - b.index)
    .map((m) => ({ label: `${m[1].replace(/\s+/g, '')} ${m[2]}`, key: labelKey(m[1].replace(/\W/g, ''), m[2]), index: m.index }));
}

/** The line's first section label ("Sec. 2", "CRN 34567"), when it opens the line (after at most a course code and a kind of meeting). */
function sectionLabel(line: string): { label: string; key: string } | null {
  const first = labelsIn(line)[0];
  return first && line.slice(0, first.index).replace(LEAD, '') === '' ? first : null;
}
const withoutLabels = (line: string) => LABELS.reduce((text, re) => text.replace(re, ' '), line);

/**
 * A meeting on this line: weekdays and a time range, plus "in <room>". Labels are left out first so "Sec. 2" isn't
 * read as a day or room, nor "Section 01 - 9:15am" as a time from 1am.
 */
function meetingIn(line: string): Weekly | null {
  const text = withoutLabels(line);
  const range = timeRange(text);
  const rest = text.replace(RANGE, ' ');
  const weekdays = weekdaysIn(rest);
  if (!range || !weekdays.length) return null;
  const room = rest.match(ROOM);
  return { weekdays, startTime: range[0], endTime: range[1], location: room ? room[1].trim() : null };
}

/** Nothing but weekdays, a time and a room: "Tuesdays and Thursdays 11:45am-1:25pm in Richards 300". */
function bareMeeting(line: string): boolean {
  let rest = withoutLabels(line).replace(RANGE, ' ').replace(ROOM, ' ');
  for (const [re] of DAYS) rest = rest.replace(new RegExp(re.source, 'gi'), ' ');
  return rest.replace(/\b[MTWRF]{2,5}\b/g, ' ').replace(/\b(?:and|every|on|from|at)\b|[^a-z0-9]/gi, '') === '';
}

const kindIn = (text: string) => {
  const word = text.match(KIND)?.[1];
  return word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : null;
};

/**
 * "Lectures: MWF 10:30-11:35am in Snell Library 108" → one weekly meeting every student attends. A meeting line that
 * opens with a section label ("Section 01: MWF 9:15-10:20am", "CRN 34567 TR 1:35-3:15pm"), or a line holding only a
 * label above a meeting line (one naming a lecture, class, lab… on either line, or holding just days, time and room),
 * is a section instead. Lines for the same section ("Sec 01 Lab: Tue …" after "Section 01: MWF …") merge into it.
 * `group` is the kind of meeting ("Lecture", "Recitation", "Lab") only when the sections mix kinds; sections naming
 * no kind next to ones that do are the lectures. Office-hours lines and exam or due-date lines with a date are skipped.
 * Sections are returned as found; the caller folds lone ones into meetings (foldSections).
 */
function meetings(lines: string[]): Pick<ClassDraft, 'meetings' | 'sections'> {
  const out: Weekly[] = [];
  const found: { kind: string | null; label: string; key: string; meeting: Weekly }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (OFFICE_HOURS.test(line) || datedItem(line)) continue;
    const label = sectionLabel(line);
    if (label) {
      const same = meetingIn(line);
      if (same) {
        found.push({ kind: kindIn(line), ...label, meeting: same });
        continue;
      }
      const next = lines[i + 1] ?? '';
      const onlyLabel = withoutLabels(line).replace(LEAD, '') === '';
      const meetingLike = MEETING_WORD.test(withoutLabels(line)) || MEETING_WORD.test(withoutLabels(next)) || bareMeeting(next);
      const below = onlyLabel && meetingLike && !OFFICE_HOURS.test(next) && !DATED.test(next) && !sectionLabel(next) ? meetingIn(next) : null;
      if (below) {
        found.push({ kind: kindIn(line) ?? kindIn(next), ...label, meeting: below });
        i++;
      }
      continue;
    }
    const meeting = MEETING_WORD.test(withoutLabels(line)) ? meetingIn(line) : null;
    if (meeting) out.push(meeting);
  }
  // The same section listed again (its lab, say) adds to it; the first spelling of its label stays. A kind joins the
  // sections naming none only when every one of its labels is among theirs ("Sec 01 Lab" for "Section 01" and 02);
  // otherwise it is a choice of its own (recitations 01-04 next to lectures 01-02).
  const plain = new Set(found.filter((f) => !f.kind).map((f) => f.key));
  const joins = (kind: string) => found.every((f) => f.kind !== kind || plain.has(f.key));
  const merged: { kind: string | null; label: string; key: string; meetings: Weekly[] }[] = [];
  for (const f of found) {
    const kind = f.kind && !joins(f.kind) ? f.kind : null;
    const same = merged.find((m) => m.key === f.key && m.kind === kind);
    if (!same) merged.push({ kind, label: f.label, key: f.key, meetings: [f.meeting] });
    else if (!same.meetings.some((m) => JSON.stringify(m) === JSON.stringify(f.meeting))) same.meetings.push(f.meeting);
  }
  const named = merged.some((m) => m.kind);
  const groupOf = (kind: string | null) => kind ?? (named ? 'Lecture' : null);
  const mixed = new Set(merged.map((m) => groupOf(m.kind))).size > 1;
  return { meetings: out, sections: merged.map((m) => ({ group: mixed ? groupOf(m.kind) : null, label: m.label, meetings: m.meetings })) };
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
