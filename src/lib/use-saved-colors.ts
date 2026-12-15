import { useCallback, useEffect, useState } from 'react';
import type { Tables } from '../../shared/database.types';
import { supabase } from './supabase';

export type SavedColor = Tables<'saved_colors'>;

export function useSavedColors() {
  const [colors, setColors] = useState<SavedColor[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase.from('saved_colors').select('*').order('created_at');
    setColors(data ?? []);
  }, []);
  useEffect(() => void load(), [load]);

  const save = async (name: string, hex: string) => {
    const { error } = await supabase.from('saved_colors').insert({ name, hex });
    if (error) throw error;
    await load();
  };
  const remove = async (id: string) => {
    await supabase.from('saved_colors').delete().eq('id', id);
    await load();
  };
  return { colors, save, remove };
}
