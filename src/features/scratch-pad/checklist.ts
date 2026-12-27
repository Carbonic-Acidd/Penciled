const OPEN = '☐';
const DONE = '☒';
const MARK = `${OPEN}\u2002`;
const MARKED = /^[☐☒]\u2002/;

export type Line = { at: number; text: string; check: 'open' | 'done' | 'none' };
export type Selected = { body: string; start: number; end: number };

function readLine(raw: string, at: number): Line {
  if (!MARKED.test(raw)) return { at, text: raw, check: 'none' };
  return { at, text: raw.slice(MARK.length), check: raw.startsWith(DONE) ? 'done' : 'open' };
}

export function readLines(body: string): Line[] {
  let at = 0;
  return body.split('\n').map((raw) => {
    const line = readLine(raw, at);
    at += raw.length + 1;
    return line;
  });
}

export const hasChecks = (body: string) => readLines(body).some((l) => l.check !== 'none');

export const toggleBox = (body: string, at: number) => body.slice(0, at) + (body[at] === OPEN ? DONE : OPEN) + body.slice(at + 1);

const lineStart = (body: string, at: number) => (at <= 0 ? 0 : body.lastIndexOf('\n', at - 1) + 1);

function chosenLines({ body, start, end }: Selected): Line[] {
  const from = lineStart(body, start);
  const last = end > start && body[end - 1] === '\n' ? end - 1 : end;
  const chosen = readLines(body).filter((l) => l.at >= from && l.at <= last);
  const filled = chosen.filter((l) => l.check !== 'none' || l.text.trim());
  return filled.length ? filled : chosen;
}

export const isListed = (selected: Selected) => chosenLines(selected).every((l) => l.check !== 'none');

export function toggleChecklist(selected: Selected): Selected {
  const { body, start, end } = selected;
  const targets = chosenLines(selected);
  const removing = isListed(selected);
  const edits = targets.filter((l) => removing || l.check === 'none').map((l) => l.at);
  const by = removing ? -MARK.length : MARK.length;
  const moved = (pos: number) => edits.reduce((to, at) => {
    if (at > pos) return to;
    return to + (removing ? -Math.min(MARK.length, pos - at) : by);
  }, pos);
  const next = [...edits].reverse().reduce((text, at) => text.slice(0, at) + (removing ? '' : MARK) + text.slice(removing ? at + MARK.length : at), body);
  return { body: next, start: moved(start), end: moved(end) };
}

export function listEdit(before: string, after: string, caret: number): { body: string; caret: number } | null {
  if (after.length === before.length + 1 && after[caret - 1] === '\n' && before.startsWith(after.slice(0, caret - 1)) && before.endsWith(after.slice(caret))) {
    const from = lineStart(after, caret - 1);
    const above = readLine(after.slice(from, caret - 1), from);
    if (above.check === 'none') return null;
    const below = after.slice(caret).split('\n', 1)[0];
    if (!above.text && !below) return { body: after.slice(0, from) + after.slice(caret), caret: from };
    if (!above.text) return { body: `${after.slice(0, from)}${MARK}\n${after.slice(from, caret - 1)}${after.slice(caret)}`, caret: caret + MARK.length };
    return { body: after.slice(0, caret) + MARK + after.slice(caret), caret: caret + MARK.length };
  }
  const from = lineStart(after, caret);
  const joined = after.length < before.length && caret > from && MARKED.test(after.slice(caret)) && before[before.length - (after.length - caret) - 1] === '\n';
  if (joined) return { body: after.slice(0, caret) + after.slice(caret + MARK.length), caret };
  const erasedGap = before.length === after.length + 1 && caret === from + 1 && before === after.slice(0, caret) + before[caret] + after.slice(caret);
  if (!erasedGap || !MARKED.test(before.slice(from))) return null;
  return { body: after.slice(0, from) + after.slice(caret), caret: from };
}

export function outsideMarker(body: string, caret: number, previous: { body: string; at: number }): number {
  const from = lineStart(body, caret);
  const text = from + MARK.length;
  if (caret >= text || !MARKED.test(body.slice(from))) return caret;
  const steppedLeft = previous.body === body && previous.at === text && caret === text - 1;
  return steppedLeft && from > 0 ? from - 1 : text;
}

export function pencilLine(width: number, seed: number): string {
  const steps = Math.max(1, Math.round(width / 28));
  const wobble = (i: number) => Math.round(Math.sin(seed * 12.9 + i * 4.7) * 16) / 10;
  const x = (i: number) => Math.round((width * i * 10) / steps) / 10;
  const curves = Array.from({ length: steps }, (_, i) => `Q${x(i + 0.5)} ${4 + wobble(2 * i + 1)} ${x(i + 1)} ${4 + wobble(2 * i + 2) / 2}`);
  return `M0 ${4 + wobble(0) / 2}${curves.join('')}`;
}
