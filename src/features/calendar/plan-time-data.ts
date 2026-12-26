import type { TablesInsert } from '../../../shared/database.types';
import { supabase } from '../../lib/supabase';

export async function pencilInSessions(rows: TablesInsert<'events'>[]): Promise<string[]> {
  const { data, error } = await supabase.from('events').insert(rows).select('id');
  if (error) throw error;
  return data.map((row) => row.id);
}

export async function eraseSessions(ids: string[]): Promise<void> {
  const { error } = await supabase.from('events').delete().in('id', ids);
  if (error) throw error;
}
