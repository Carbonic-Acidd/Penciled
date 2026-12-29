import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { Tables } from '../../shared/database.types';
import { isOnline, OFFLINE_EDIT } from './online';
import { settle } from './settle';
import { supabase } from './supabase';

export type SavedColor = Tables<'saved_colors'>;

const named = (name: string) => (c: { name: string }) => c.name.trim().toLowerCase() === name.trim().toLowerCase();
const failure = (doing: string) => new Error(isOnline() ? `Couldn’t ${doing}. Check your connection and try again.` : OFFLINE_EDIT);

const without = (id: string) => (all: SavedColor[]) => all.filter((c) => c.id !== id);
const ageKey = (c: SavedColor) => `${c.created_at} ${c.id}`;
const byAge = (a: SavedColor, b: SavedColor) => (ageKey(a) < ageKey(b) ? -1 : 1);

export function useSavedColors() {
  const [colors, setColors] = useState<SavedColor[]>([]);
  const slide = (next: (all: SavedColor[]) => SavedColor[]) => settle(() => flushSync(() => setColors(next)));
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const inOrder = <T,>(job: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(job);
    queue.current = run.catch(() => {});
    return run;
  };
  const load = useCallback(async () => {
    const { data } = await supabase.from('saved_colors').select('*').order('created_at').order('id');
    if (data) setColors(data);
  }, []);
  useEffect(() => void load(), [load]);

  /** Names are unique per user (case and spaces ignored), so a second tap can't add the same color twice. */
  const save = (name: string, hex: string) => inOrder(async () => {
    const { error } = await supabase.from('saved_colors').insert({ name, hex });
    if (error?.code === '23505') {
      // Already saved: fine if it's this very color (a tap that raced the first), otherwise say so.
      const { data } = await supabase.from('saved_colors').select('name, hex');
      const same = data?.find(named(name));
      if (!same) throw error;
      if (same.hex.toLowerCase() !== hex.toLowerCase()) throw new Error(`You already have a color named ${same.name}.`);
    } else if (error) throw failure('save this color');
    await load();
  });
  const putBack = (color: SavedColor) => slide((all) => [...without(color.id)(all), color].sort(byAge));
  const remove = (color: SavedColor) => {
    slide(without(color.id));
    return inOrder(async () => {
      const { error } = await supabase.from('saved_colors').delete().eq('id', color.id);
      if (error) {
        putBack(color);
        throw failure('remove this color');
      }
      setColors(without(color.id));
    });
  };
  const restore = (color: SavedColor) => {
    putBack(color);
    return inOrder(async () => {
      const { error } = await supabase.from('saved_colors').insert(color);
      if (!error) return;
      const { data } = error.code === '23505' ? await supabase.from('saved_colors').select('id, name') : { data: null };
      if (data?.some((c) => c.id === color.id)) return;
      slide(without(color.id));
      const taken = data?.find(named(color.name))?.name;
      if (!taken) throw failure(`bring back ${color.name}`);
      await load();
      return taken;
    });
  };
  return { colors, save, remove, restore };
}
