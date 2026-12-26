import { useCallback, useEffect, useState } from 'react';
import type { Tables } from '../../shared/database.types';
import { DUPLICATE } from '../../shared/db';
import { db } from './db';
import { isOnline, OFFLINE_EDIT } from './online';

export type SavedColor = Tables<'saved_colors'>;

export function useSavedColors() {
  const [colors, setColors] = useState<SavedColor[]>([]);
  const load = useCallback(async () => {
    const { data } = await db.from('saved_colors').select('*').order('created_at');
    if (data) setColors(data);
  }, []);
  useEffect(() => void load(), [load]);

  /** Names are unique per user (case and spaces ignored), so a second tap can't add the same color twice. */
  const save = async (name: string, hex: string) => {
    const { error } = await db.from('saved_colors').insert({ name, hex });
    if (error?.code === DUPLICATE) {
      // Already saved: fine if it's this very color (a tap that raced the first), otherwise say so.
      const { data } = await db.from('saved_colors').select('name, hex');
      const same = data?.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
      if (!same) throw error;
      if (same.hex.toLowerCase() !== hex.toLowerCase()) throw new Error(`You already have a color named ${same.name}.`);
    } else if (error) throw new Error(isOnline() ? 'Couldn’t save this color. Check your connection and try again.' : OFFLINE_EDIT);
    await load();
  };
  const remove = async (id: string) => {
    await db.from('saved_colors').delete().eq('id', id);
    await load();
  };
  return { colors, save, remove };
}
