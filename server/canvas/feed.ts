import { zonedToUtc } from '../../shared/time.js';

export type CanvasCourse = { id: number; code: string };
export type CanvasAssignment = { id: number; course_id: number; name: string; due_at: string; html_url: string };
export type CanvasFeed = { courses: CanvasCourse[]; assignments: CanvasAssignment[] };

type Prop = { params: string; value: string };

/** Unfolds lines and returns each VEVENT as a map of property name → first value. */
function vevents(ics: string): Map<string, Prop>[] {
  const out: Map<string, Prop>[] = [];
  let current: Map<string, Prop> | null = null;
  for (const line of ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (line === 'BEGIN:VEVENT') current = new Map();
    else if (line === 'END:VEVENT') {
      if (current) out.push(current);
      current = null;
    } else if (current) {
      const colon = line.indexOf(':');
      if (colon < 1) continue;
      const head = line.slice(0, colon);
      const semi = head.indexOf(';');
      const name = (semi < 0 ? head : head.slice(0, semi)).toUpperCase();
      if (!current.has(name)) current.set(name, { params: semi < 0 ? '' : head.slice(semi + 1), value: line.slice(colon + 1) });
    }
  }
  return out;
}

const unescapeText = (s: string) => s.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));

/** DTSTART → ISO UTC. A date-only due date (Canvas "all day") means due by 11:59pm in the user's timezone. */
export function parseDue({ params, value }: Prop, tz: string): string | null {
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4]) return zonedToUtc(date, '23:59', tz).toISOString();
  const time = `${m[4]}:${m[5]}`;
  const tzid = params.match(/TZID=([^;]+)/i)?.[1];
  if (m[7] || (tzid && /^(UTC|Etc\/UTC|GMT)$/i.test(tzid))) return new Date(`${date}T${time}:${m[6] ?? '00'}Z`).toISOString();
  return zonedToUtc(date, time, tzid ?? tz).toISOString(); // a named zone, or a floating time in the user's zone
}

/**
 * Reads a Canvas Calendar Feed (canvas-lms CalendarEvent::IcalEvent): assignments have
 * URL …/calendar?include_contexts=course_<course>…#assignment_<id> and SUMMARY "Title [COURSE_CODE]".
 * Calendar events, sub-assignments and personal items are skipped.
 */
export function parseCanvasFeed(ics: string, tz: string): CanvasFeed {
  const courses = new Map<number, string>();
  const assignments = new Map<number, CanvasAssignment>();
  for (const ev of vevents(ics)) {
    const url = ev.get('URL')?.value ?? '';
    const id = Number(url.match(/#assignment_(\d+)$/)?.[1] ?? ev.get('UID')?.value.match(/^event-assignment-(\d+)$/)?.[1]);
    const courseId = Number(url.match(/include_contexts=course_(\d+)/)?.[1]);
    const start = ev.get('DTSTART');
    if (!id || !courseId || !start || assignments.has(id)) continue;
    let due: string | null;
    let origin: string;
    try {
      due = parseDue(start, tz);
      origin = new URL(url).origin;
    } catch {
      continue; // unknown TZID or a malformed URL
    }
    if (!due) continue;
    const summary = unescapeText(ev.get('SUMMARY')?.value ?? '').trim();
    const bracket = summary.match(/^(.*?)\s*\[([^\]]+)\]$/);
    const code = bracket?.[2].trim() ?? `Course ${courseId}`;
    courses.set(courseId, code);
    assignments.set(id, {
      id, course_id: courseId, name: (bracket?.[1] ?? summary).trim() || 'Untitled', due_at: due,
      html_url: `${origin}/courses/${courseId}/assignments/${id}`,
    });
  }
  return { courses: [...courses].map(([id, code]) => ({ id, code })), assignments: [...assignments.values()] };
}
