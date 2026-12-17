import { PRESET_NAMES, PRESETS } from '../../shared/colors.js';
import type { ClassDraft } from '../../shared/syllabus.js';
import { addDays, weekdayOf } from '../../shared/time.js';
import { geminiEnabled } from '../gemini.js';
import { HttpError } from '../http.js';
import type { Db } from '../supabase.js';
import { extractClassGemini } from './extract-gemini.js';
import { extractClassRule } from './extract-rule.js';
import { pdfText } from './extract-text.js';

// Subject words in a class name → preset color names, best first. First matching row wins.
const SUBJECT_COLORS: [RegExp, string[]][] = [
  [/\b(math\w*|calculus|algebra|statistic\w*|probability|geometry|discrete|comput\w*|programming|software|algorithms?|data|cs|ds|cy)\b/i, ['Blue', 'Teal', 'Purple']],
  [/\b(phys|physics|engineer\w*|mechanic\w*|thermo\w*|energy|eece)\b/i, ['Orange', 'Mustard']],
  [/\b(chem\w*|ocean\w*|marine)\b/i, ['Teal', 'Green']],
  [/\b(bio\w*|ecolog\w*|environment\w*|sustainab\w*|earth|health|nursing|nutrition|envr)\b/i, ['Green', 'Teal']],
  [/\b(art|arts|music|design|theat\w*|film|dance|media|artd|mscr)\b/i, ['Pink', 'Purple']],
  [/\b(writing|english|literature|philosoph\w*|history|language|spanish|french|chinese|engw|engl|phil|hist)\b/i, ['Purple', 'Pink']],
  [/\b(business|econ\w*|financ\w*|accounting|marketing|management|entrepreneur\w*|acct|fina|mktg)\b/i, ['Mustard', 'Orange']],
  [/\b(law|politic\w*|government|policy|sociolog\w*|psycholog\w*|pols|psyc)\b/i, ['Slate', 'Blue']],
];
const hexOf = (name: string) => PRESETS[PRESET_NAMES.indexOf(name)];

/**
 * A preset color that suits the class and no other class in the semester uses: the suggestion (a preset name or hex,
 * from Gemini) first, then colors for the subject, then the presets in order. When every preset is taken, the best fit.
 */
export function pickColor(name: string, used: string[], suggested?: string | null): string {
  const taken = new Set(used.map((c) => c.toLowerCase()));
  const suggestion = suggested && (PRESETS.includes(suggested.toLowerCase()) ? suggested.toLowerCase() : hexOf(suggested));
  const subject = (SUBJECT_COLORS.find(([re]) => re.test(name))?.[1] ?? []).map(hexOf);
  const ranked = [suggestion, ...subject, ...PRESETS].filter((c): c is string => !!c);
  return ranked.find((c) => !taken.has(c)) ?? ranked[0];
}

/**
 * First and last class: the first and last days inside the semester that fall on a meeting weekday (the semester's
 * own dates when there are no meetings, or none land inside it).
 */
export function fitDates(semesterStart: string, semesterEnd: string, weekdays: number[]): { startDate: string; endDate: string } {
  const days = new Set(weekdays);
  let start = semesterStart;
  let end = semesterEnd;
  for (let i = 0; i < 7 && !days.has(weekdayOf(start)) && start < semesterEnd; i++) start = addDays(start, 1);
  for (let i = 0; i < 7 && !days.has(weekdayOf(end)) && end > semesterStart; i++) end = addDays(end, -1);
  return days.size && days.has(weekdayOf(start)) && start <= end ? { startDate: start, endDate: end } : { startDate: semesterStart, endDate: semesterEnd };
}

/** Read a syllabus uploaded to the user's drafts folder into a filled class form. Writes nothing. */
export async function draftClass(db: Db, userId: string, path: string, semesterId: string): Promise<ClassDraft> {
  if (!path.startsWith(`${userId}/drafts/`)) throw new HttpError(400, 'File is not in your drafts folder');
  const [{ data: semester }, { data: classes }] = await Promise.all([
    db.from('semesters').select('start_date, end_date').eq('id', semesterId).eq('user_id', userId).single(),
    db.from('classes').select('color').eq('semester_id', semesterId).eq('user_id', userId),
  ]);
  if (!semester) throw new HttpError(404, 'Semester not found');
  const used = (classes ?? []).map((c) => c.color);

  const file = await db.storage.from('syllabi').download(path);
  if (file.error) throw new HttpError(404, 'Syllabus file not found');
  const bytes = new Uint8Array(await file.data.arrayBuffer());

  const usedNames = used.map((c) => PRESET_NAMES[PRESETS.indexOf(c.toLowerCase())]).filter(Boolean);
  let found: ClassDraft | null = geminiEnabled() ? await extractClassGemini(bytes, semester.start_date, semester.end_date, usedNames) : null;
  if (!found) {
    let text: string;
    try {
      text = await pdfText(bytes);
    } catch {
      throw new HttpError(400, 'Could not read that PDF');
    }
    found = { ...extractClassRule(text, semester.start_date), color: '' };
  }
  // Dates the syllabus doesn't state come from the semester and the meeting days.
  const fit = fitDates(semester.start_date, semester.end_date, found.meetings.flatMap((m) => m.weekdays));
  return { ...found, startDate: found.startDate ?? fit.startDate, endDate: found.endDate ?? fit.endDate, color: pickColor(found.name ?? '', used, found.color) };
}
