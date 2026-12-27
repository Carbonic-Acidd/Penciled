import { useCallback, useEffect, useState } from 'react';
import type { Tables } from '../../shared/database.types';
import { isOnline, OFFLINE_EDIT } from './online';
import { supabase } from './supabase';

export type SavedColor = Tables<'saved_colors'>;

const named = (name: string) => (c: { name: string }) => c.name.trim().toLowerCase() === name.trim().toLowerCase();
const failure = (doing: string) => new Error(isOnline() ? `Couldn’t ${doing}. Check your connection and try again.` : OFFLINE_EDIT);

export function useSavedColors() {
  const [colors, setColors] = useState<SavedColor[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase.from('saved_colors').select('*').order('created_at').order('id');
    if (data) setColors(data);
  }, []);
  useEffect(() => void load(), [load]);

  /** Names are unique per user (case and spaces ignored), so a second tap can't add the same color twice. */
  const save = async (name: string, hex: string) => {
    const { error } = await supabase.from('saved_colors').insert({ name, hex });
    if (error?.code === '23505') {
      // Already saved: fine if it's this very color (a tap that raced the first), otherwise say so.
      const { data } = await supabase.from('saved_colors').select('name, hex');
      const same = data?.find(named(name));
      if (!same) throw error;
      if (same.hex.toLowerCase() !== hex.toLowerCase()) throw new Error(`You already have a color named ${same.name}.`);
    } else if (error) throw failure('save this color');
    await load();
  };
  const remove = async (id: string) => {
    const { error } = await supabase.from('saved_colors').delete().eq('id', id);
    if (error) throw failure('remove this color');
    setColors((all) => all.filter((c) => c.id !== id));
  };
  const restore = async (color: SavedColor) => {
    const { error } = await supabase.from('saved_colors').insert(color);
    let taken: string | undefined;
    if (error) {
      const { data } = error.code === '23505' ? await supabase.from('saved_colors').select('id, name') : { data: null };
      const back = data?.some((c) => c.id === color.id);
      taken = back ? undefined : data?.find(named(color.name))?.name;
      if (!back && !taken) throw failure(`bring back ${color.name}`);
    }
    await load();
    return taken;
  };
  return { colors, save, remove, restore };
}
