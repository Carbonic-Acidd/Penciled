import { useRef, useState } from 'react';
import { readDeletion, type Deletion } from '../../shared/delete-undo';
import type { ItemTable } from '../../shared/quick-add-undo';
import { utcToZoned } from '../../shared/time';
import { offerUndo } from '../lib/data-events';
import { isOnline, OFFLINE_EDIT } from '../lib/online';
import { useSearchParams } from '../lib/router';
import { supabase } from '../lib/supabase';
import { useFinish } from './form-bar';
import { Icon } from './icon';

export function DeleteButton({ table, id, kind, tz, fail }: { table: ItemTable; id: string; kind: string; tz: string; fail: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const params = useSearchParams();
  const finish = useFinish();
  const deletion = useRef<Deletion>(null);

  async function remove() {
    if (!isOnline()) return fail(OFFLINE_EDIT);
    setBusy(true);
    try {
      deletion.current = (await readDeletion(supabase, table, id)) ?? deletion.current;
      await supabase.from(table).delete().eq('id', id).throwOnError();
    } catch (e) {
      console.error(e);
      return fail(`Couldn’t delete the ${kind}. Check your connection and try again.`);
    } finally {
      setBusy(false);
    }
    if (!deletion.current) return fail(`This ${kind} has already been deleted.`);
    const { events: [event], coursework: [work] } = deletion.current.rows;
    const date = params.get('date') ?? utcToZoned(new Date(event ? event.starts_at : work.due_at), tz).date;
    offerUndo(deletion.current);
    finish(`/?view=${params.get('view') ?? 'month'}&date=${date}`);
  }

  return (
    <div className="danger-zone">
      <button type="button" className="text-button danger" disabled={busy} onClick={remove}><Icon name="eraser" size={18} />Delete {kind}</button>
    </div>
  );
}
