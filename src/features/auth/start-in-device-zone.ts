import { deviceZone } from '../../lib/device-zone';
import { notifyDataChanged } from '../../lib/data-events';
import { supabase } from '../../lib/supabase';

export async function startInDeviceZone(userId: string): Promise<void> {
  const timezone = deviceZone();
  if (!timezone) return;
  await supabase.from('profiles').update({ timezone }).eq('user_id', userId);
  notifyDataChanged();
}
