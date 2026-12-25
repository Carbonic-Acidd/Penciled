import { PRESET_NAMES, PRESETS } from '../../shared/colors.js';
import type { ClassDraft, ClassSection } from '../../shared/syllabus.js';
import { MAX_SYLLABUS_BYTES, SYLLABUS_TOO_BIG } from '../../shared/syllabus-size.js';
import { fitDates } from '../../shared/time.js';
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

type Weekly = ClassDraft['meetings'][number];
const slot = (m: Weekly) => `${[...new Set(m.weekdays)].sort().join('')} ${m.startTime}-${m.endTime}`;
const slots = (ms: Weekly[]) => [...new Set(ms.map((m) => `${slot(m)} ${m.location?.trim().toLowerCase() ?? ''}`))].sort().join('|');

/**
 * Tidies the sections a read found so the student is only asked to choose where there is a choice. Sections without
 * meetings and duplicates (same group, same meetings) are dropped; a group left with one section (so every section in
 * it was identical) folds into `meetings`; a shared meeting at the same days and times as a meeting inside a remaining
 * section is dropped (Gemini sometimes lists it in both), as are repeated shared meetings. Groups keep their order of
 * first appearance (group names compared ignoring case), sections their syllabus order.
 */
export function foldSections(meetings: Weekly[], sections: ClassSection[]): Pick<ClassDraft, 'meetings' | 'sections'> {
  const groups = new Map<string | null, ClassSection[]>(); // keyed by the group in lowercase; sections carry its first spelling
  for (const s of sections) {
    if (!s.meetings.length) continue;
    const key = s.group?.trim().toLowerCase() || null;
    const list = groups.get(key) ?? [];
    const group = list[0]?.group ?? (s.group?.trim() || null);
    if (!list.some((o) => slots(o.meetings) === slots(s.meetings))) list.push({ ...s, group, label: s.label.trim() || `Section ${list.length + 1}` });
    groups.set(key, list);
  }
  const kept = [...groups.values()].filter((list) => list.length > 1).flat();
  const shared = [...meetings, ...[...groups.values()].filter((list) => list.length === 1).flatMap((list) => list[0].meetings)];
  const inSection = new Set(kept.flatMap((s) => s.meetings.map(slot)));
  const out: Weekly[] = [];
  for (const m of shared) {
    if (inSection.has(slot(m))) continue;
    const same = out.find((o) => slot(o) === slot(m));
    if (!same) out.push({ ...m });
    else same.location ??= m.location;
  }
  return { meetings: out, sections: kept };
}

/**
 * A read finished into the class form: sections folded, a color that suits it, and the dates the syllabus doesn't
 * state fitted to the semester over the weekdays of every meeting, sections included (the form re-fits once a section
 * is picked, using `datesFitted`). Without a stated room, the first room of the meetings left after folding (a lone
 * section's room included).
 */
export function completeDraft(found: Omit<ClassDraft, 'datesFitted'>, semesterStart: string, semesterEnd: string, used: string[]): ClassDraft {
  const { meetings, sections } = foldSections(found.meetings, found.sections);
  const weekdays = [...meetings, ...sections.flatMap((s) => s.meetings)].flatMap((m) => m.weekdays);
  const fit = fitDates(semesterStart, semesterEnd, weekdays);
  return {
    ...found, meetings, sections, location: found.location ?? meetings.find((m) => m.location)?.location ?? null,
    startDate: found.startDate ?? fit.startDate, endDate: found.endDate ?? fit.endDate, datesFitted: { start: !found.startDate, end: !found.endDate },
    color: pickColor(found.name ?? '', used, found.color),
  };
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
  if (file.data.size > MAX_SYLLABUS_BYTES) throw new HttpError(413, SYLLABUS_TOO_BIG);
  const bytes = new Uint8Array(await file.data.arrayBuffer());

  const usedNames = used.map((c) => PRESET_NAMES[PRESETS.indexOf(c.toLowerCase())]).filter(Boolean);
  let found: Omit<ClassDraft, 'datesFitted'> | null = geminiEnabled() ? await extractClassGemini(bytes, semester.start_date, semester.end_date, usedNames) : null;
  if (!found) {
    let text: string;
    try {
      text = await pdfText(bytes);
    } catch {
      throw new HttpError(400, 'Could not read that PDF');
    }
    found = { ...extractClassRule(text, semester.start_date), color: '' };
  }
  return completeDraft(found, semester.start_date, semester.end_date, used);
}
