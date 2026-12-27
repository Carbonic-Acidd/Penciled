import { useLayoutEffect, useRef, useState } from 'react';
import { ColorWheel, useColorWheel } from '../../components/color-picker';
import { Icon } from '../../components/icon';
import { Toast } from '../../components/toast';
import { erase } from '../../lib/erase';
import { useSavedColors, type SavedColor } from '../../lib/use-saved-colors';

export function SavedColors() {
  const { colors, save, remove, restore } = useSavedColors();
  const { open: addingColor, setOpen: setAddingColor, toggle: addColor, panel: wheelPanel, close: closeWheel } = useColorWheel();
  const [gone, setGone] = useState<SavedColor[]>([]);
  const [error, setError] = useState('');
  const [undoFailed, setUndoFailed] = useState('');
  const [taken, setTaken] = useState('');
  const [drawn, setDrawn] = useState('');
  const focusNext = useRef<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const last = gone.at(-1);

  useLayoutEffect(() => {
    const id = focusNext.current;
    if (id === null) return;
    focusNext.current = null;
    if (document.activeElement !== document.body && !document.activeElement?.closest('.toast')) return;
    (list.current?.querySelector<HTMLElement>(`[data-color="${id}"] button`) ?? addColor.current)?.focus();
  }, [colors, addColor]);

  async function removeColor(color: SavedColor, chip: HTMLElement) {
    const near = (chip.nextElementSibling ?? chip.previousElementSibling)?.getAttribute('data-color') ?? '';
    setError('');
    await erase(chip);
    try {
      focusNext.current = near;
      await remove(color.id);
    } catch (e) {
      focusNext.current = null;
      chip.classList.remove('erasing');
      return setError((e as Error).message);
    }
    setUndoFailed('');
    setTaken('');
    setGone((all) => [...all.filter((c) => c.id !== color.id), color]);
  }

  async function undo(color: SavedColor) {
    setDrawn(color.id);
    focusNext.current = gone.length > 1 && document.activeElement?.closest('.toast') ? null : color.id;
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
        <ul className="saved-colors" ref={list}>
          {colors.map((c) => (
            <li key={c.id} data-color={c.id} className={`saved-color${c.id === drawn ? ' drawn' : ''}`}>
              <span className="color-dot" style={{ ['--c' as string]: c.hex }} />
              <span>{c.name}</span>
              <button type="button" className="saved-color-remove" aria-label={`Remove ${c.name}`} onClick={(e) => void removeColor(c, e.currentTarget.closest('li')!)}><Icon name="close" size={14} /></button>
            </li>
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
