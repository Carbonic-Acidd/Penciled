import { quickAddParseSchema, stripTrigger, type QuickAddParse } from '../../shared/quick-add.js';
import { utcToZoned } from '../../shared/time.js';
import { geminiJson } from '../gemini.js';

const schema = {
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

/** Gemini parser. Returns null on any failure so the caller can fall back to the rule parser. */
export async function parseGemini(input: string, now: Date, tz: string): Promise<QuickAddParse | null> {
  const local = utcToZoned(now, tz);
  const weekday = new Date(`${local.date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  const prompt = [
    'Turn this sentence into one calendar item. Make your best guess; never ask questions.',
    `Now is ${weekday} ${local.date} ${local.time} (${tz}). Dates and times you return are local to that zone; bare weekdays mean the next one.`,
    'kind is "event" unless the sentence is clearly an assignment, quiz, exam or project.',
    'title: the name only, without date, time, duration or location words. Keep every word of the name, including words like "Generate".',
    'Use null for anything not stated. Do not invent a duration or location.',
    `Sentence: ${stripTrigger(input)}`,
  ].join('\n');
  const raw = await geminiJson(prompt, schema);
  const parsed = quickAddParseSchema.safeParse(raw);
  if (raw && !parsed.success) console.error('[gemini] quick-add output didn’t match the schema; using the rule parser', parsed.error.issues);
  return parsed.success ? parsed.data : null;
}
