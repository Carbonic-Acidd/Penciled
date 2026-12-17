import { useRef, useState, type PointerEvent, type RefObject } from 'react';
import { Icon } from '../../components/icon';

const LETTERS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const SYMBOLS = ['1234567890', '-/:;()$&@"', ".,?!'#"];

/**
 * Phone: the add sheet's own keyboard, a ruled notebook page with pencil-outlined keys (the field has inputMode="none",
 * so the system keyboard stays away). Types at the caret; Shift is one tap and comes on by itself at the start of a
 * sentence; Delete repeats while held; 123 swaps in numbers and symbols.
 */
export function SketchKeyboard({ text, input, onText, onAdd, onMic, listening }: {
  text: string;
  input: RefObject<HTMLInputElement | null>;
  onText: (text: string) => void;
  onAdd: () => void;
  /** Absent without speech recognition in this browser. */
  onMic?: () => void;
  listening: boolean;
}) {
  const [shift, setShift] = useState(false);
  const [symbols, setSymbols] = useState(false);
  const repeat = useRef<{ timer: number; fired: boolean } | null>(null);
  const caps = shift || /(^|[.!?]\s+)$/.test(text);

  function edit(insert: string | null) {
    const el = input.current;
    if (!el || listening) return;
    const v = el.value;
    let a = el.selectionStart ?? v.length;
    const b = el.selectionEnd ?? v.length;
    if (insert === null && a === b) a = Math.max(0, a - 1);
    const next = v.slice(0, a) + (insert ?? '') + v.slice(b);
    const at = a + (insert ?? '').length;
    onText(next);
    // After React writes the value, put the caret back where the edit ended.
    requestAnimationFrame(() => el.setSelectionRange(at, at));
  }
  const type = (c: string) => (edit(caps && !symbols ? c.toUpperCase() : c), setShift(false));

  // Keys never take focus from the field (so its caret stays), and show the highlighter while pressed.
  const press = (e: PointerEvent<HTMLButtonElement>) => (e.preventDefault(), e.currentTarget.classList.add('pressed'));
  const release = (e: PointerEvent<HTMLButtonElement>) => {
    const key = e.currentTarget;
    setTimeout(() => key.classList.remove('pressed'), 90);
    if (repeat.current) clearTimeout(repeat.current.timer);
  };
  const handlers = { onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(), onPointerDown: press, onPointerUp: release, onPointerLeave: release, onPointerCancel: release };
  const holdDelete = (e: PointerEvent<HTMLButtonElement>) => {
    press(e);
    const state = { timer: 0, fired: false };
    const tick = () => ((state.fired = true), edit(null), (state.timer = window.setTimeout(tick, 70)));
    state.timer = window.setTimeout(tick, 420);
    repeat.current = state;
  };

  const keys = (row: string) => row.split('').map((c) => (
    <button key={c} type="button" className="key" aria-label={c} {...handlers} onClick={() => type(c)}>{caps && !symbols ? c.toUpperCase() : c}</button>
  ));
  const rows = symbols ? SYMBOLS : LETTERS;
  return (
    <div className="sketch-keys" role="group" aria-label="Keyboard">
      <div className="key-row">{keys(rows[0])}</div>
      <div className={`key-row${symbols ? '' : ' inset'}`}>{keys(rows[1])}</div>
      <div className="key-row">
        {symbols
          ? <span className="key-gap" />
          : <button type="button" className={`key special${caps ? ' on' : ''}`} aria-label="Shift" aria-pressed={caps} {...handlers} onClick={() => setShift(!caps)}><Icon name="up" size={20} /></button>}
        {keys(rows[2])}
        <button
          type="button" className="key special" aria-label="Delete" {...handlers} onPointerDown={holdDelete}
          onClick={() => (repeat.current?.fired ? (repeat.current = null) : edit(null))}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden><path d="M9 6h11v12H9l-6-6zM12.5 9.5l5 5M17.5 9.5l-5 5" /></svg>
        </button>
      </div>
      <div className="key-row">
        <button type="button" className="key special wide" aria-label={symbols ? 'Letters' : 'Numbers and symbols'} {...handlers} onClick={() => (setSymbols(!symbols), setShift(false))}>{symbols ? 'abc' : '123'}</button>
        {onMic && <button type="button" className={`key special${listening ? ' on' : ''}`} aria-label={listening ? 'Done speaking' : 'Speak'} {...handlers} onClick={onMic}><Icon name="mic" size={20} /></button>}
        <button type="button" className="key space" aria-label="Space" {...handlers} onClick={() => edit(' ')}>space</button>
        <button type="button" className="key add" aria-label="Add" disabled={!text.trim()} {...handlers} onClick={onAdd}>Add<Icon name="up" size={17} /></button>
      </div>
    </div>
  );
}
