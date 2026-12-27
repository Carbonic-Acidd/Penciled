import { useCallback, useState } from 'react';
import { deletedText, undoDeletion, type Deletion } from '../../shared/delete-undo';
import { Toast } from '../components/toast';
import { holdDataChanges, notifyDataChanged, setItemHidden, useDeletions } from '../lib/data-events';
import { eraseItem } from '../lib/erase';
import { landItem } from '../lib/land';
import { isOnline } from '../lib/online';
import { supabase } from '../lib/supabase';

const LOOK_MS = 200;
const RETRY_MS = 60_000;

const lookThenErase = (id: string) => new Promise((resolve) => setTimeout(resolve, LOOK_MS)).then(() => eraseItem(id));

const without = (gone: Deletion[]) => (all: Deletion[]) => all.filter((item) => !gone.includes(item));

export function DeletedToast() {
  const [items, setItems] = useState<Deletion[]>([]);
  const [stuck, setStuck] = useState<Deletion[]>([]);

  useDeletions(useCallback(async (deletion: Deletion) => {
    await holdDataChanges(lookThenErase(deletion.id));
    setItems((all) => [...all, deletion]);
  }, []));

  async function putBack(wanted: Deletion[]) {
    setItems(without(wanted));
    setStuck(without(wanted));
    const errors = await Promise.all(wanted.map((item) => undoDeletion(supabase, item)));
    const back = wanted.filter((_, i) => !errors[i]);
    setStuck((all) => [...all, ...without(back)(wanted)]);
    back.forEach(({ id }) => setItemHidden(id, false));
    notifyDataChanged();
    if (back.length) void landItem(back[back.length - 1].id, () => null, () => {});
  }

  if (stuck.length) {
    return (
      <Toast key="stuck" ms={RETRY_MS} onClose={() => isOnline() && setStuck([])} undo={() => void putBack(stuck)} undoLabel="Try again">
        <span className="added-text">Couldn’t undo. Check your connection.</span>
      </Toast>
    );
  }
  return items.length > 0 && <Toast key="deleted" onClose={() => setItems([])} undo={() => void putBack(items)}><span className="link">{deletedText(items)}</span></Toast>;
}
