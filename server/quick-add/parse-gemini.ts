import { quickAddParseSchema, stripTrigger, type QuickAddParse } from '../../shared/quick-add.js';
import { utcToZoned } from '../../shared/time.js';
import { geminiJson } from '../gemini.js';
import type { ColorChoice } from './learned-defaults.js';

const baseSchema = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    kind: { type: 'STRING', enum: ['event', 'assignment', 'quiz', 'exam', 'project'] },
    date: { type: 'STRING', nullable: true, description: 'YYYY-MM-DD, local' },
    time: { type: 'STRING', nullable: true, description: 'HH:MM 24h, local' },
    durationMinutes: { type: 'INTEGER', nullable: true },
    location: { type: 'STRING', nullable: true },
  },
  required: ['title', 'kind', 'date', 'time', 'durationMinutes', 'location'],
};

/**
 * Gemini parser. Returns null on any failure so the caller can fall back to the rule parser.
 * `colors` are the only colors it may pick (saved colors and past event colors).
 */
export async function parseGemini(input: string, now: Date, tz: string, colors: ColorChoice[] = []): Promise<QuickAddParse | null> {
  const local = utcToZoned(now, tz);
  const weekday = new Date(`${local.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const hexes = [...new Set(colors.map((c) => c.hex))];
  const schema = hexes.length
    ? { ...baseSchema, properties: { ...baseSchema.properties, color: { type: 'STRING', nullable: true, enum: hexes } }, required: [...baseSchema.required, 'color'] }
    : baseSchema;
  const prompt = [
    'Turn this sentence into one calendar item. Make your best guess; never ask questions.',
    `Now is ${weekday} ${local.date} ${local.time} (${tz}). Dates and times you return are local to that zone; bare weekdays mean the next one.`,
    'kind is "event" unless the sentence is clearly an assignment, quiz, exam or project.',
    'title: the name only, without date, time, duration or location words. Keep every word of the name, including words like "Generate".',
    'Clean up title and location: fix obvious spelling mistakes (the input is often dictated), capitalize the first word and proper nouns,',
    'and write course codes in capitals ("cs 3500" → "CS 3500"). Title in sentence case ("club meeting" → "Club meeting");',
    'location as a proper place name ("snell library" → "Snell Library"). Don\'t add words, expand abbreviations or "correct" unfamiliar names.',
    'Use null for anything not stated. Do not invent a duration or location.',
    ...(hexes.length
      ? [
          'color: pick one of the colors below only if the item clearly belongs with it: the same activity, group or person as a past event',
          '(e.g. "Barkada" goes with "Barkada practice"), or it fits a saved color\'s name (a party fits "Parties"). Otherwise null.',
          ...colors.map((c) => `- ${c.label}: ${c.hex}`),
        ]
      : []),
    `Sentence: ${stripTrigger(input)}`,
  ].join('\n');
  const raw = await geminiJson(prompt, schema);
  const parsed = quickAddParseSchema.safeParse(raw);
  if (raw && !parsed.success) console.error('[gemini] quick-add output didn’t match the schema; using the rule parser', parsed.error.issues);
  if (!parsed.success) return null;
  // Never trust a color outside the offered list.
  const color = parsed.data.color?.toLowerCase();
  return { ...parsed.data, color: color && hexes.includes(color) ? color : null };
}
