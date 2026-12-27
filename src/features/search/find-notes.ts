import type { NoteLine } from '../../lib/open-note';
import { fold, hit } from './find-matches';

export const PER_TAB = 3;
const MARKERS = /^\s*(?:(?:[-*•]|\d{1,3}[.)]|[☐☒✓])(?:\s+|$))+/;
const LEAD = 48;
const KEEP = 24;

export type Note = { id: string; name: string; color: string | null; body: string };

export type NoteHit = {
  key: string;
  tabId: string;
  title: string;
  detail: string;
  color: string;
  line: NoteLine | null;
  inside: boolean;
};

function excerpt(text: string, words: string[]): string {
  const found = [...text.matchAll(/\S+/g)].find((token) => words.some((word) => fold(token[0]).includes(word)));
  if (!found || found.index <= LEAD) return text;
  const near = text.slice(found.index - KEEP, found.index);
  return `…${near.slice(near.search(/\s/) + 1)}${text.slice(found.index)}`;
}

function matchTab(tab: Note, words: string[]): NoteHit[] {
  const name = fold(tab.name);
  const match = (text: string) => {
    const hits = words.map((word) => hit(text, word));
    return hits.includes(null) ? null : { inside: hits.includes('inside') };
  };
  const shared = { tabId: tab.id, color: tab.color ?? 'var(--rule)' };
  const lines = tab.body.split('\n').flatMap((text, index) => {
    const shown = text.replace(MARKERS, '').trim();
    const folded = fold(shown);
    const found = words.some((word) => folded.includes(word)) && match(`${name}\n${folded}`);
    return found ? [{ ...shared, ...found, key: `note:${tab.id}:${index}`, title: excerpt(shown, words), detail: tab.name, line: { index, text } }] : [];
  });
  if (!lines.length) {
    const named = match(name);
    return named ? [{ ...shared, ...named, key: `note:${tab.id}`, title: tab.name, detail: 'Note', line: null }] : [];
  }
  const kept = lines.sort((a, b) => Number(a.inside) - Number(b.inside)).slice(0, PER_TAB);
  const more = lines.length - kept.length;
  if (more) kept[kept.length - 1].detail += `, ${more} more line${more === 1 ? '' : 's'}`;
  return kept;
}

export function matchNotes(tabs: Note[], query: string): NoteHit[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return tabs.flatMap((tab) => matchTab(tab, words)).sort((a, b) => Number(a.inside) - Number(b.inside));
}

export function share(events: number, notes: number, max: number): [number, number] {
  const forNotes = Math.min(notes, Math.max(max - events, Math.floor(max / 2)));
  return [Math.min(events, max - forNotes), forNotes];
}
