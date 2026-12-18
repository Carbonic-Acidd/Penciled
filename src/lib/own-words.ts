import { supabase } from './supabase';

/** The user's own words for the phone keyboard's suggestions: class names and recent event titles (none if it can't load). */
export async function ownWords(): Promise<string[]> {
  try {
    const [classes, events] = await Promise.all([
      supabase.from('classes').select('name'),
      supabase.from('events').select('title').order('created_at', { ascending: false }).limit(200),
    ]);
    return [...(classes.data ?? []).map((c) => c.name), ...(events.data ?? []).map((e) => e.title)];
  } catch {
    return [];
  }
}
