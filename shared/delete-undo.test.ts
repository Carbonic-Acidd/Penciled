import { describe, expect, it } from 'vitest';
import type { Tables } from './database.types.js';
import { deletedText, type Deletion } from './delete-undo.js';

const deletion = (rows: { events?: { title: string; repeat: string }[]; coursework?: { title: string }[] }): Deletion => ({
  table: rows.events ? 'events' : 'coursework',
  id: 'x',
  duplicateReviewIds: [],
  rows: { events: (rows.events ?? []) as Tables<'events'>[], coursework: (rows.coursework ?? []) as Tables<'coursework'>[], occurrence_completions: [], review_items: [] },
});
const once = deletion({ events: [{ title: 'Dentist', repeat: 'once' }] });
const weekly = deletion({ events: [{ title: 'Chess', repeat: 'weekly' }] });
const work = deletion({ coursework: [{ title: 'Essay' }] });

describe('deletedText', () => {
  it.each([
    [[once], 'Deleted Dentist'],
    [[work], 'Deleted Essay'],
    [[weekly], 'Deleted every week of Chess'],
    [[once, weekly], 'Deleted every week of Chess and 1 more'],
    [[once, weekly, work], 'Deleted Essay and 2 more'],
  ])('%#: %s', (items, text) => expect(deletedText(items)).toBe(text));
});
