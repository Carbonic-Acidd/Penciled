import { z } from 'zod';
import { quickAddParseSchema, stripTrigger, type QuickAddParse } from '../../shared/quick-add.js';
import { utcToZoned } from '../../shared/time.js';
import { geminiJson } from '../gemini.js';
import type { ColorChoice } from './learned-defaults.js';
import type { ClassChoice } from './parser.js';

const MAX_MORE = 4;

const geminiItem = quickAddParseSchema.extend({
  color: z.string().nullable().optional(),
  until: quickAddParseSchema.shape.until,
  every: z.boolean().nullable().optional(),
  said: z.string().nullable().optional(),
});
const geminiReply = geminiItem.extend({ more: z.array(geminiItem).max(MAX_MORE).nullable().optional() });

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

const baseSchema = {
  type: 'OBJECT',
  properties: {
    intent: { type: 'STRING', enum: ['add', 'done', 'unclear'] },
    title: { type: 'STRING' },
    kind: { type: 'STRING', enum: ['event', 'assignment', 'quiz', 'exam', 'project'] },
    date: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD, local' },
    time: { type: 'STRING', nullable: true, description: 'HH:MM 24h, local' },
    durationMinutes: { type: 'INTEGER', nullable: true },
    location: { type: 'STRING', nullable: true },
    said: { type: 'STRING', description: 'the words of the sentence this request comes from, copied as typed' },
    until: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD, local: last day of a done request covering several days' },
    every: { type: 'BOOLEAN', description: 'the request says all or every of something' },
  },
  required: ['intent', 'title', 'kind', 'date', 'time', 'durationMinutes', 'location', 'said', 'until', 'every'],
};

/**
 * Gemini parser: the first request, with any others in `more`. Returns null on any failure so the caller can fall back
 * to the rule parser.
 * `colors` are the only colors it may pick (saved colors and past event colors, answered by name and returned as
 * the hex); `classes` the only classIds.
 */
export async function parseGemini(input: string, now: Date, tz: string, colors: ColorChoice[] = [], classes: ClassChoice[] = []): Promise<(QuickAddParse & { more: QuickAddParse[] }) | null> {
  const local = utcToZoned(now, tz);
  const weekday = new Date(`${local.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  // Gemini answers with a color's name, not its hex: it picks a category ("Exercise") far more reliably than a code.
  const colorByName = new Map(colors.map((c) => [c.name, c.hex.toLowerCase()]));
  const names = [...colorByName.keys()];
  const saved = colors.filter((c) => c.source === 'saved');
  const pastEvents = colors.filter((c) => c.source === 'event');
  const ids = classes.map((c) => c.id);
  const properties: Record<string, object> = { ...baseSchema.properties };
  const required = [...baseSchema.required];
  if (names.length) {
    properties.color = { type: 'STRING', nullable: true, enum: names, description: 'name of one of the colors listed, or null' };
    required.push('color');
  }
  if (ids.length) {
    properties.classId = { type: 'STRING', nullable: true, enum: ids };
    required.push('classId');
  }
  const item = { type: 'OBJECT', properties, required };
  const schema = {
    ...baseSchema,
    properties: { ...properties, more: { type: 'ARRAY', maxItems: MAX_MORE, items: item, description: 'the 2nd to 5th requests; empty when only one thing is asked' } },
    required: [...required, 'more'],
  };
  const prompt = [
    'Turn a student\'s sentence into calendar requests. Make your best guess; never ask questions.',
    'Understand it like a chat assistant would: read through typos, slang and shorthand ("tmrw", "hw", "nxt wk", "lab rep") and dictation',
    'slips ("can sell my class" means "cancel my class"; "council" in "student council" is a name, not cancel). You only name what was asked.',
    'Several requests: one entry for each distinct thing asked. The first goes in the top-level fields, the others in "more" (empty when',
    'only one thing is asked). A list of classes under one verb ("cancel diff eq and physics monday") is one entry per class. A verb or',
    'day said once applies to every entry it governs. A single name containing "and" or a list of people is still one entry.',
    'said: copy the words of the sentence this entry comes from, exactly as typed (typos and all), including a shared verb or day.',
    'Never add a word that is not in the sentence.',
    `Now is ${weekday} ${local.date} ${local.time} (${tz}). Dates and times you return are local to that zone; bare weekdays mean the next one.`,
    'intent: "add" for a new item. "done" when the sentence asks to cancel, skip, mark done/complete, check off or cross off an existing class,',
    'event or piece of coursework, or says it was canceled, is off, isn\'t happening ("no OOD lecture tomorrow", "I don\'t have physics Monday"),',
    'or that work was finished, submitted or turned in. Read through typos and shorthand: "cancle", "calss", "differnetial", "statcs", "hw",',
    '"cancel/mark as done". A sentence that names a class or coursework and any of these is ALWAYS "done", never "unclear".',
    'For "done": title = the item to mark done, without the verb, "my" or the day ("Diff eq class", "Design problem 4 statics homework");',
    'kind = its coursework kind if it is homework/an assignment, quiz, exam or project, else "event" (classes and events);',
    'date = the day it refers to, null unless a day is named — never assume today. A day said without a year means the nearest such day,',
    'past or future ("december 7th" in mid-December is the one just gone); a bare weekday means the coming one unless the sentence is in the',
    'past tense ("was canceled Monday" → the Monday just gone).',
    'A stretch of days for the same thing is ONE entry with date = its first day and until = its last, never one entry per day.',
    'Weeks run Sunday to Saturday: "this week" is the current one, "next week" the one after, "rest of the week" today through Saturday,',
    '"mon thru wed" those three days. "week of the 17th" = the Sunday–Saturday week containing the nearest 17th whose week is not wholly',
    'past, unless the sentence is in the past tense. until is null when only one day, or none, is meant.',
    'every: true when the entry says all or every of something ("all my classes", "every diff eq lecture"), else false.',
    '"all my classes" or "no classes friday" with no class named → every true, classId null, title "Classes".',
    '"unclear" when it isn\'t a calendar request: gibberish, random words, filler, a fragment with no recognisable activity, or speech clearly',
    'not meant for a calendar (an accidental button press picking up a conversation). A short sentence naming a real activity ("Dentist") is "add".',
    'kind is "event" unless the sentence is clearly an assignment, quiz, exam or project. "test", "midterm", "final" → exam; "hw", "pset", "problem set" → assignment.',
    'title: the name only, without date, time, duration or location words, and without lead-ins like "I have a". Keep every word of the name, including words like "Generate".',
    'The place goes only in location, never also in the title: "Party at nathans house friday" → title "Party", location "Nathan\'s house".',
    'Clean up title and location: fix obvious spelling mistakes (the input is often dictated), capitalize the first word and proper nouns,',
    'and write course codes in capitals ("cs 3500" → "CS 3500"). Title in sentence case ("club meeting" → "Club meeting");',
    'location as a proper place name ("snell library" → "Snell Library"). Don\'t add words, expand abbreviations or "correct" unfamiliar names.',
    'Use null for anything not stated. Do not invent a duration or location.',
    'For coursework, set time only when an exact clock time is said ("night", "tonight", "end of day", "by Thursday" → null); an exam or quiz with no time → null.',
    ...(ids.length
      ? [
          'classId: the class below the sentence refers to by name, course code, nickname, abbreviation or a misspelling ("diff eq" or',
          '"differnetial equations" → Differential Equations and Linear Algebra, "OOD" → Object-Oriented Design, "lin alg" → Linear Algebra,',
          '"statcs" → Statics). Otherwise null.',
          ...classes.map((c) => `- ${c.id}: ${c.name}`),
        ]
      : []),
    ...(names.length
      ? [
          'color: the name of one color below, or null.',
          ...(saved.length
            ? [
                'Saved colors are the user\'s categories. When the item is a kind of thing a saved color names, pick it by meaning, not',
                'only by matching words: "house party", "birthday party", "frat formal" → "Parties"; "rock climbing", "dance practice",',
                '"gym", "soccer", "run" → "Exercise"; "chess club meeting" → "Clubs"; "shift at the cafe" → "Work".',
                'Saved colors:',
                ...saved.map((c) => `- ${c.name}`),
              ]
            : []),
          ...(pastEvents.length
            ? [
                `${saved.length ? 'Otherwise, a' : 'A'} past event's color when the item is the same activity, group or person ("Barkada" → "Barkada practice").`,
                'Past events:',
                ...pastEvents.map((c) => `- ${c.name}`),
              ]
            : []),
          `${saved.length ? 'Prefer a fitting saved color over a past event. ' : ''}null only when nothing fits.`,
        ]
      : []),
    'Examples, worked as if today were Tuesday 2026-03-10 (use the real date above; classId is that class\'s id from the list):',
    '"cancle all my diff eq clases for the week of the 17th" → one entry: done, "Diff eq class", date 2026-03-15, until 2026-03-21, every true.',
    '"cancel diff eq monday and add dentist tue 3pm" → two: done "Diff eq class" 2026-03-16, said "cancel diff eq monday";',
    'add "Dentist" 2026-03-17 15:00, said "add dentist tue 3pm".',
    '"finished statics hw and physics lab report" → two done assignments: said "finished statics hw" and "finished physics lab report".',
    '"can sell physics and diff eq tmrw" → two done class entries, both 2026-03-11: said "can sell physics tmrw" and "can sell diff eq tmrw".',
    '"no classes mon thru wed nxt wk" → one entry: done, "Classes", date 2026-03-16, until 2026-03-18, every true, classId null.',
    '"student council tmrw 5pm" → one entry: add "Student council" 2026-03-11 17:00.',
    `Sentence: ${stripTrigger(input)}`,
  ].join('\n');
  const raw = await geminiJson(prompt, schema);
  const parsed = geminiReply.safeParse(raw);
  if (raw && !parsed.success) console.error('[gemini] quick-add output didn’t match the schema; using the rule parser', parsed.error.issues);
  if (!parsed.success) return null;
  const sentence = new Set(wordsOf(input));
  const checked = ({ color, classId, said, until, every, ...rest }: z.infer<typeof geminiItem>): QuickAddParse => {
    const saidWords = wordsOf(said ?? '');
    return {
      ...rest,
      color: colorByName.get(color ?? '') ?? null,
      classId: classId && ids.includes(classId) ? classId : null,
      ...(said && saidWords.length && saidWords.every((w) => sentence.has(w)) ? { said } : {}),
      ...(until && rest.date && until >= rest.date ? { until } : {}),
      ...(every ? { every } : {}),
    };
  };
  const { more, ...first } = parsed.data;
  return { ...checked(first), more: (more ?? []).map(checked) };
}
