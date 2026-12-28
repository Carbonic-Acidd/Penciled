import { isNetworkError, isOnline } from './online';
import { supabase } from './supabase';
import { composeMark, flushMarks, forgetStored, isStillShown, keepWhileSending, showOverOlder, waitToSave, type DoneChange, type Sent, type WaitingMark } from './waiting-marks';

const ALREADY_MARKED = '23505';
const ITEM_DELETED = '23503';

function write({ target, done, markedAt }: WaitingMark) {
  const completions = supabase.from('occurrence_completions');
  const whole = { is_completed: done, completed_at: done ? markedAt : null };
  switch (target.kind) {
    case 'meeting':
      return done
        ? completions.insert({ class_id: target.classId, occurrence_date: target.date, occurrence_time: target.time })
        : completions.delete().eq('class_id', target.classId).eq('occurrence_date', target.date).eq('occurrence_time', target.time);
    case 'weekly':
      return done
        ? completions.insert({ event_id: target.eventId, occurrence_date: target.date })
        : completions.delete().eq('event_id', target.eventId).eq('occurrence_date', target.date);
    case 'event':
      return supabase.from('events').update(whole).eq('id', target.eventId);
    case 'coursework':
      return supabase.from('coursework').update(whole).eq('id', target.courseworkId);
    default: {
      const _exhaustive: never = target;
      return _exhaustive;
    }
  }
}

export function sentAs(status: number, code: string | undefined): Sent {
  if ((status >= 200 && status < 300) || code === ALREADY_MARKED || code === ITEM_DELETED) return 'saved';
  if (status === 0) return 'unreachable';
  if (status === 401 || status === 408 || status === 429 || status >= 500) return 'later';
  return 'refused';
}

export async function sendMark(mark: WaitingMark): Promise<Sent> {
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user.id !== mark.owner) return isOnline() ? 'later' : 'unreachable';
    const { status, error } = await write(mark);
    return sentAs(status, error?.code);
  } catch (e) {
    return isNetworkError(e) ? 'unreachable' : 'later';
  }
}

export const saveWaitingMarks = () => flushMarks(sendMark);

export class MarkRefused extends Error {}

export function saveDone(change: DoneChange): () => Promise<void> {
  const mark = composeMark(change);
  showOverOlder(mark);
  const { kept, letGo } = keepWhileSending(mark);
  return async () => {
    try {
      if (isOnline() && !isStillShown(change.key)) {
        const [sent] = await Promise.all([sendMark(mark), kept]);
        if (sent !== 'unreachable') await forgetStored(mark);
        if (sent === 'saved') return;
        if (sent === 'refused') throw new MarkRefused();
        if (sent === 'later') throw new Error('Couldn’t save that.');
      }
      await waitToSave(mark);
    } finally {
      letGo();
    }
    if (isOnline()) void saveWaitingMarks();
  };
}
