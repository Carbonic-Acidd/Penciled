import { selectAll, type Db } from '../supabase.js';
import { dueTomorrowMessage, isGoodHour } from './due-tomorrow-message.js';
import { getPushSender, type PushSender } from './sender.js';

const AT_ONCE = 10;
const LOOKAHEAD_MS = 3 * 86_400_000;

async function messageFor(service: Db, userId: string, now: Date) {
  const { data: profile, error: profileError } = await service.from('profiles').select('timezone').eq('user_id', userId).single();
  if (profileError) throw profileError;
  if (!isGoodHour(profile.timezone, now)) return null;
  const { data: work, error } = await service
    .from('coursework')
    .select('id, title, kind, due_at, duration_minutes, class_id, classes(id, name, start_date, end_date, class_patterns(kind, weekdays, start_time, end_time))')
    .eq('user_id', userId)
    .eq('is_completed', false)
    .gte('due_at', now.toISOString())
    .lt('due_at', new Date(now.getTime() + LOOKAHEAD_MS).toISOString())
    .order('due_at')
    .order('id');
  if (error) throw error;
  return dueTomorrowMessage(work, profile.timezone, now);
}

export async function sendDueTomorrow(
  service: Db,
  { now = new Date(), sender = getPushSender() }: { now?: Date; sender?: PushSender } = {},
): Promise<{ users: number; sent: number; failed: number }> {
  const devices = await selectAll((from, to) => service.from('push_subscriptions').select('user_id').order('id').range(from, to));
  const users = [...new Set(devices.map((d) => d.user_id))];
  const waiting = [...users];
  let sent = 0;
  let failed = 0;
  async function work() {
    for (let userId = waiting.pop(); userId; userId = waiting.pop()) {
      try {
        const message = await messageFor(service, userId, now);
        if (!message) continue;
        await sender.send(userId, message);
        sent++;
      } catch (err) {
        failed++;
        console.error(`[cron] due tomorrow failed for ${userId}`, err);
      }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return { users: users.length, sent, failed };
}
