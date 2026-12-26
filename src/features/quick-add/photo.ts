import type { PhotoContext, PhotoWrite } from '../../../shared/photo';
import { undoChanges } from '../../../shared/quick-add-undo';
import { where } from '../../../shared/db';
import type { QuickAddUndo } from '../../../shared/quick-add';
import { addDays, todayIn } from '../../../shared/time';
import { db } from '../../lib/db';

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

export async function loadPhotoContext(): Promise<PhotoContext> {
  const { data: profile } = await db.from('profiles').select('timezone').single().throwOnError();
  const tz = profile.timezone;
  const today = todayIn(tz);
  const from = `${addDays(today, -2)}T00:00:00Z`;
  const [classes, events, coursework] = await Promise.all([
    db.from('classes').select('id, name, color, start_date, end_date, class_patterns(id, kind, weekdays, start_time, end_time, location)').gte('end_date', today).order('name').throwOnError(),
    db.from('events').select('id, title, starts_at, duration_minutes, repeat, weekdays, repeat_until, timezone')
      .anyOf(where.eq('repeat', 'weekly'), where.gte('starts_at', from)).order('starts_at').throwOnError(),
    db.from('coursework').select('title, due_at').gte('due_at', from).order('due_at').throwOnError(),
  ]);
  return {
    tz, today, events: events.data, coursework: coursework.data,
    classes: classes.data.map(({ class_patterns, ...c }) => ({ ...c, patterns: class_patterns })),
  };
}

export type PhotoDraft = { id: string; write: PhotoWrite };

const deletes = (items: { id: string }[]): QuickAddUndo[] => items.flatMap(({ id }) => (['events', 'coursework'] as const).map((table) => ({ undo: 'delete', table, id })));

export async function removePhotoItems(items: { id: string }[]): Promise<void> {
  const failed = await undoChanges(db, deletes(items));
  if (failed) throw failed;
}

export async function savePhotoDrafts(drafts: PhotoDraft[]): Promise<void> {
  const events = drafts.flatMap(({ id, write }) => (write.table === 'events' ? [{ ...write.row, id, source: 'quick_add' }] : []));
  const coursework = drafts.flatMap(({ id, write }) => (write.table === 'coursework' ? [{ ...write.row, id, source: 'quick_add' }] : []));
  try {
    if (events.length) await db.from('events').upsert(events).throwOnError();
    if (coursework.length) await db.from('coursework').upsert(coursework).throwOnError();
  } catch (e) {
    await removePhotoItems(drafts).catch(() => {});
    throw e;
  }
}
