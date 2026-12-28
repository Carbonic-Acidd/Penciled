import { useLayoutEffect, useRef, useState } from 'react';
import { ColorWheel, useColorWheel } from '../../components/color-picker';
import { Toast } from '../../components/toast';
import { rubOut } from '../../lib/erase';
import { useSavedColors, type SavedColor } from '../../lib/use-saved-colors';
import { SavedColorChip } from './saved-color-chip';

function dotAndName(chip: HTMLElement) {
  const { left, top, height } = chip.getBoundingClientRect();
  const middle = top + height / 2;
  return { left: left + 8, right: chip.querySelector('.saved-color-name')!.getBoundingClientRect().right, top: middle - 8, bottom: middle + 8 };
}

export function SavedColors() {
  const { colors, save, remove, restore } = useSavedColors();
  const { open: addingColor, setOpen: setAddingColor, toggle: addColor, panel: wheelPanel, close: closeWheel } = useColorWheel();
  const [gone, setGone] = useState<SavedColor[]>([]);
  const [error, setError] = useState('');
  const [undoFailed, setUndoFailed] = useState('');
  const [taken, setTaken] = useState('');
  const [drawn, setDrawn] = useState('');
  const focusNext = useRef<{ id: string; ring?: boolean } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const last = gone.at(-1);

  useLayoutEffect(() => {
    const next = focusNext.current;
    if (!next) return;
    focusNext.current = null;
    if (document.activeElement !== document.body && !document.activeElement?.closest('.toast')) return;
    (list.current?.querySelector<HTMLElement>(`[data-color="${next.id}"] button`) ?? addColor.current)?.focus({ focusVisible: next.ring });
  }, [colors, addColor]);

  async function removeColor(color: SavedColor, chip: HTMLElement) {
    const near = (chip.nextElementSibling ?? chip.previousElementSibling)?.getAttribute('data-color') ?? '';
    const ring = !!chip.querySelector(':focus-visible');
    setError('');
    const redraw = await rubOut([chip], dotAndName(chip));
    try {
      focusNext.current = { id: near, ring };
      await remove(color.id);
    } catch (e) {
      focusNext.current = null;
      redraw();
      return setError((e as Error).message);
    }
    setUndoFailed('');
    setTaken('');
    setGone((all) => [...all.filter((c) => c.id !== color.id), color]);
  }

  async function undo(color: SavedColor) {
    setDrawn(color.id);
    focusNext.current = gone.length > 1 && document.activeElement?.closest('.toast') ? null : { id: color.id };
    setTaken('');
    setUndoFailed('');
    setGone((all) => all.filter((c) => c.id !== color.id));
    try {
      const other = await restore(color);
      if (other) setTaken(`You already have a color named ${other}.`);
    } catch (e) {
      setUndoFailed((e as Error).message);
      setGone((all) => [...all, color]);
      requestAnimationFrame(() => document.activeElement === document.body && addColor.current?.focus());
    }
  }

  function forget() {
    setGone([]);
    setTaken('');
    setUndoFailed('');
  }

  return (
    <div className="pref-item">
      <div className="pref-row">
        <span className="pref-label">Saved colors</span>
        <button ref={addColor} type="button" className="btn small" aria-expanded={addingColor} onClick={() => setAddingColor(!addingColor)}>Add a color</button>
      </div>
      {addingColor && <ColorWheel panel={wheelPanel} onCancel={closeWheel} onSave={(name, hex) => save(name, hex).then(closeWheel)} />}
      {colors.length ? (
        <ul className="saved-colors" data-settle ref={list}>
          {colors.map((c) => (
            <SavedColorChip key={c.id} color={c} drawn={c.id === drawn} onRemove={(chip) => removeColor(c, chip)} />
          ))}
        </ul>
      ) : (
        <p className="setting-text">Colors you save show up here and whenever you pick a color for a class or event.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {(last || taken) && (
        <Toast onClose={forget} undo={last ? () => void undo(last) : undefined}>
          <span className="added-text">{undoFailed || [taken, last && `Removed ${last.name}`].filter(Boolean).join(' ')}</span>
        </Toast>
      )}
    </div>
  );
}
