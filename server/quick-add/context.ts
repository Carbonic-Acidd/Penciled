import type { Db } from '../supabase.js';
import type { learnDefaults } from './learned-defaults.js';
import type { CurrentClass, DoneCompletion, DoneCoursework, DoneEvent } from './plan-done.js';

export type SnapClass = CurrentClass & { ref: string; color: string | null };
export type SnapWork = DoneCoursework & { ref: string; progress: number | null; source: string; is_edited: boolean };
export type SnapEvent = DoneEvent & { ref: string; location: string | null; color: string | null; source: string; is_edited: boolean };
export type SnapCompletion = DoneCompletion & { id: string; occurrence_time: string | null };
export type PastEvent = Parameters<typeof learnDefaults>[1][number];

export type Snapshot = {
  tz: string;
  today: string;
  now: Date;
  semester: { start_date: string; end_date: string } | null;
  classes: SnapClass[];
  allClasses: SnapClass[];
  coursework: SnapWork[];
  events: SnapEvent[];
  completions: SnapCompletion[];
  saved: { name: string; hex: string }[];
  past: PastEvent[];
};

export async function loadSnapshot(db: Db, userId: string, now: Date): Promise<Snapshot> {
  void db;
  void userId;
  void now;
  throw new Error('not built');
}

export function renderSnapshot(snap: Snapshot): string {
  void snap;
  throw new Error('not built');
}
