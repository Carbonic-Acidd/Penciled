import { useCallback, useState } from 'react';
import { deletedText, undoDeletion, type Deletion } from '../../shared/delete-undo';
import { Toast } from '../components/toast';
import { caughtUp } from '../lib/cache';
import { holdDataChanges, notifyDataChanged, setItemHidden, useDeletions } from '../lib/data-events';
import { eraseItem } from '../lib/erase';
import { landItem } from '../lib/land';
import { useOnline } from '../lib/online';
import { supabase } from '../lib/supabase';

const LOOK_MS = 200;
const RETRY_MS = 60_000;

const lookThenErase = (id: string) => new Promise((resolve) => setTimeout(resolve, LOOK_MS)).then(() => eraseItem(id));

const without = (gone: Deletion[]) => (all: Deletion[]) => all.filter((item) => !gone.includes(item));

export function DeletedToast() {
  const [items, setItems] = useState<Deletion[]>([]);
  const online = useOnline();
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
    notifyDataChanged();
    await caughtUp();
    wanted.forEach(({ id }) => setItemHidden(id, false));
    if (back.length) void landItem(back[back.length - 1].id, () => null, () => {});
  }

  return (
    <>
      {stuck.length > 0 && (
        <Toast key={`stuck ${online}`} lane="stuck" ms={RETRY_MS} onClose={() => online && setStuck([])} undo={() => void putBack(stuck)} undoLabel="Try again">
          <span className="added-text">Couldn’t undo. Check your connection.</span>
        </Toast>
      )}
      {items.length > 0 && <Toast onClose={() => setItems([])} undo={() => void putBack(items)}><span className="link">{deletedText(items)}</span></Toast>}
    </>
  );
}
