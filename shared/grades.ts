import { z } from 'zod';
import { COURSEWORK_KINDS, type CourseworkKind } from './coursework.js';

export type Weights = Record<CourseworkKind, number>;
export type Scored = { kind: string; score?: number | null };
export type Need =
  | { kind: 'final'; grade: number }
  | { kind: 'complete' }
  | { kind: 'secured' }
  | { kind: 'needs'; percent: number }
  | { kind: 'beyond'; percent: number };

export const MAX_SCORE = 200;
export const SCORE_ERROR = 'Use a score from 0 to 200, with two decimals at most.';
const SLACK = 1e-6;
const TOTAL_SLACK = 0.05 + SLACK;

const percent = z.number().min(0).max(100).default(0);
const weightsSchema = z
  .object({ assignment: percent, quiz: percent, exam: percent, project: percent } satisfies Record<CourseworkKind, typeof percent>)
  .refine((weights) => reaches100(total(weights)));

const total = (weights: Weights) => COURSEWORK_KINDS.reduce((sum, kind) => sum + weights[kind], 0);
const reaches100 = (sum: number) => Math.abs(sum - 100) < TOTAL_SLACK;

export function readWeights(stored: unknown): Weights | null {
  const parsed = weightsSchema.safeParse(stored);
  return parsed.success ? parsed.data : null;
}

export function gradeSummary(weights: Weights, items: Scored[]): { soFar: number | null; earned: number; left: number } {
  let earned = 0;
  let left = 0;
  let scoredWeight = 0;
  let scoredPoints = 0;
  const scale = 100 / total(weights);
  for (const kind of COURSEWORK_KINDS) {
    const weight = weights[kind] * scale;
    if (!weight) continue;
    const ofKind = items.filter((i) => i.kind === kind);
    if (!ofKind.length) {
      left += weight;
      continue;
    }
    const scores = ofKind.flatMap((i) => i.score ?? []);
    const sum = scores.reduce((a, b) => a + b, 0);
    earned += (weight * sum) / ofKind.length / 100;
    left += (weight * (ofKind.length - scores.length)) / ofKind.length;
    if (scores.length) {
      scoredWeight += weight;
      scoredPoints += (weight * sum) / scores.length;
    }
  }
  return { soFar: scoredWeight ? scoredPoints / scoredWeight : null, earned, left };
}

export function needed(items: Scored[], weights: Weights, goal: number, ended: boolean): Need {
  const { earned, left } = gradeSummary(weights, items);
  if (left < SLACK) return ended ? { kind: 'final', grade: earned } : { kind: 'complete' };
  const short = goal - earned;
  if (short < SLACK) return { kind: 'secured' };
  const raw = (short / left) * 100;
  const rounded = Math.abs(raw - Math.round(raw)) < SLACK ? Math.round(raw) : raw;
  return rounded > 100 ? { kind: 'beyond', percent: rounded } : { kind: 'needs', percent: rounded };
}

export function formatPercent(value: number, round: 'nearest' | 'up' = 'nearest'): string {
  const tenths = round === 'up' ? Math.ceil(value * 10 - SLACK) : Math.round(value * 10 + SLACK);
  return `${tenths / 10}%`;
}

const decimal = (text: string) => text.trim().replace(/%$/, '').trim().replace(',', '.');

export function parseScore(text: string): { ok: true; score: number | null } | { ok: false } {
  const value = decimal(text);
  if (!value) return { ok: true, score: null };
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(value) || Number(value) > MAX_SCORE) return { ok: false };
  return { ok: true, score: Number(value) };
}

export function weightsFrom(fields: Record<CourseworkKind, string>): { ok: true; weights: Weights | null } | { ok: false; error: string } {
  const read = (kind: CourseworkKind) => {
    const value = decimal(fields[kind]);
    if (!value) return 0;
    return /^(\d+(\.\d*)?|\.\d+)$/.test(value) && Number(value) <= 100 ? Number(value) : NaN;
  };
  const weights: Weights = { assignment: read('assignment'), quiz: read('quiz'), exam: read('exam'), project: read('project') };
  const sum = total(weights);
  if (Number.isNaN(sum)) return { ok: false, error: 'Use numbers from 0 to 100.' };
  if (!sum) return { ok: true, weights: null };
  if (!reaches100(sum)) return { ok: false, error: `These add up to ${Math.round(sum * 100) / 100}. They need to reach 100.` };
  return { ok: true, weights };
}
