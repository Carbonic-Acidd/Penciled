import type { PhotoContext, PhotoItem, PhotoWrite } from '../../../shared/photo';
import { undoChanges } from '../../../shared/quick-add-undo';
import type { QuickAddUndo } from '../../../shared/quick-add';
import { addDays, todayIn } from '../../../shared/time';
import { supabase } from '../../lib/supabase';

const LONG_SIDE = 1600;
const QUALITY = 0.85;

export async function shrinkPhoto(file: Blob): Promise<string> {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, LONG_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const paper = canvas.getContext('2d')!;
  paper.fillStyle = '#fff';
  paper.fillRect(0, 0, canvas.width, canvas.height);
  paper.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return canvas.toDataURL('image/jpeg', QUALITY).split(',')[1];
}

export async function loadPhotoContext(items: PhotoItem[]): Promise<PhotoContext> {
  const { data: profile } = await supabase.from('profiles').select('timezone').single().throwOnError();
  const tz = profile.timezone;
  const today = todayIn(tz);
  const dates = items.flatMap((i) => i.date ?? []).sort();
  const from = `${addDays(dates[0] ?? today, -2)}T00:00:00Z`;
  const to = `${addDays(dates.at(-1) ?? today, 3)}T00:00:00Z`;
  const [classes, events, coursework] = await Promise.all([
    supabase.from('classes').select('id, name, color, start_date, end_date, class_patterns(id, kind, weekdays, start_time, end_time, location)').gte('end_date', today).throwOnError(),
    supabase.from('events').select('id, title, starts_at, duration_minutes, repeat, weekdays, repeat_until, timezone')
      .or(`repeat.eq.weekly,and(starts_at.gte."${from}",starts_at.lt."${to}")`).throwOnError(),
    supabase.from('coursework').select('title, due_at').gte('due_at', from).lt('due_at', to).throwOnError(),
  ]);
  return {
    tz, today, events: events.data, coursework: coursework.data,
    classes: classes.data.map(({ class_patterns, ...c }) => ({ ...c, patterns: class_patterns })),
  };
}

export type PhotoDraft = { id: string; write: PhotoWrite };

const deletes = (drafts: PhotoDraft[]): QuickAddUndo[] => drafts.map(({ id, write }) => ({ undo: 'delete', table: write.table, id }));

export async function removePhotoDrafts(drafts: PhotoDraft[]): Promise<void> {
  const failed = await undoChanges(supabase, deletes(drafts));
  if (failed) throw failed;
}

export async function savePhotoDrafts(drafts: PhotoDraft[]): Promise<void> {
  const events = drafts.flatMap(({ id, write }) => (write.table === 'events' ? [{ ...write.row, id, source: 'quick_add' }] : []));
  const coursework = drafts.flatMap(({ id, write }) => (write.table === 'coursework' ? [{ ...write.row, id, source: 'quick_add' }] : []));
  const once = { onConflict: 'id', ignoreDuplicates: true };
  try {
    if (events.length) await supabase.from('events').upsert(events, once).throwOnError();
    if (coursework.length) await supabase.from('coursework').upsert(coursework, once).throwOnError();
  } catch (e) {
    await removePhotoDrafts(drafts).catch(() => {});
    throw e;
  }
}
