import { useSyncExternalStore } from 'react';
import type { Weights } from '../../../shared/grades';
import { notifyDataChanged } from '../../lib/data-events';
import { supabase } from '../../lib/supabase';

export async function saveWeights(classId: string, weights: Weights | null) {
  const { error } = await supabase.from('classes').update({ grade_weights: weights }).eq('id', classId).select('id').single();
  if (error) throw error;
  notifyDataChanged();
}

export async function saveScore(courseworkId: string, score: number | null) {
  const { error } = await supabase.from('coursework').update({ score }).eq('id', courseworkId).select('id').single();
  if (error) throw error;
  notifyDataChanged();
}

let lost = '';
const listeners = new Set<() => void>();

export function setLostScore(message: string) {
  lost = message;
  listeners.forEach((l) => l());
}

export const useLostScore = () => useSyncExternalStore(
  (l) => (listeners.add(l), () => void listeners.delete(l)),
  () => lost,
);
