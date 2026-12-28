import { useEffect, useMemo, useState, type KeyboardEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { showCaret } from '../../components/sketch-keyboard/show-caret';
import { composeInto, flipStyle, hasStyle, isList, looksOf, outsideMark, readNote, renumber, stylesAt, tick, toggleList, toggleStyle, typeInto, writeNote, type List, type Selected, type Style } from './note-format';

export type Tool = { kind: 'style'; name: Style } | { kind: 'list'; name: List };
type Caret = { text: string; at: number };

type Options = {
  id: string;
  body: string;
  latest: () => string;
  field: RefObject<HTMLTextAreaElement | null>;
  type: (body: string, alone?: boolean) => void;
};

export function useFormatting({ id, body, latest, field, type }: Options) {
  const note = useMemo(() => readNote(body), [body]);
  const { formatted, hasChecks } = useMemo(() => looksOf(note), [note]);
  const [seen, setSeen] = useState<{ text: string; start: number; end: number }>();
  const [armed, setArmed] = useState<Caret & { id: string; styles: number }>();
  const end = note.text.length;
  const selected: Selected = { start: end, end, ...(seen?.text === note.text ? seen : null), ...note };
  const armedHere = (text: string, at: number) => (armed?.id === id && armed.text === text && armed.at === at ? armed.styles : undefined);
  const styles = (selected.start === selected.end ? armedHere(note.text, selected.start) : undefined) ?? stylesAt(selected);

  useEffect(() => {
    let previous: Caret = { text: '', at: 0 };
    const follow = () => {
      const el = field.current;
      if (!el || document.activeElement !== el) return;
      const { value: text, selectionStart: start, selectionEnd: end } = el;
      setSeen({ text, start, end });
      setArmed((picked) => (picked?.text === text && picked.at === start && picked.at === end ? picked : undefined));
      if (start !== end) return;
      const at = outsideMark(text, start, previous);
      previous = { text, at };
      if (at !== start) el.setSelectionRange(at, at);
    };
    document.addEventListener('selectionchange', follow);
    return () => document.removeEventListener('selectionchange', follow);
  }, [field]);

  function write(el: HTMLTextAreaElement, next: Selected, alone = false) {
    const { scrollTop } = el;
    flushSync(() => type(writeNote(next), alone));
    el.scrollTo({ top: scrollTop });
  }

  function select(el: HTMLTextAreaElement, { text, start, end }: Selected) {
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    el.setSelectionRange(start, end);
    setSeen({ text, start, end });
    showCaret(el);
  }

  function change(el: HTMLTextAreaElement, composing: boolean) {
    const before = readNote(latest());
    const { value, selectionStart: caret } = el;
    const inserted = Math.max(0, value.length - before.text.length);
    const next = (composing ? composeInto : typeInto)(before, value, caret, armedHere(before.text, caret - inserted));
    if (composing || next.text === value) return type(writeNote(next));
    write(el, next);
    select(el, next);
  }

  function finishComposing(el: HTMLTextAreaElement) {
    const typed = { ...readNote(latest()), start: el.selectionStart, end: el.selectionEnd };
    const next = renumber(typed);
    if (next === typed) return;
    write(el, next);
    select(el, next);
  }

  function apply(tool: Tool) {
    const el = field.current;
    if (!el) return;
    const now = { ...readNote(latest()), start: el.selectionStart, end: el.selectionEnd };
    const next = tool.kind === 'list' ? toggleList(now, tool.name) : toggleStyle(now, tool.name);
    if (next) write(el, next, true);
    else if (tool.kind === 'style') setArmed({ id, text: now.text, at: now.start, styles: flipStyle(armedHere(now.text, now.start) ?? stylesAt(now), tool.name) });
    select(el, next ?? now);
  }

  function tickAt(at: number) {
    const el = field.current;
    if (!el) return;
    const { selectionStart: start, selectionEnd: end } = el;
    const typing = document.activeElement === el;
    write(el, tick({ ...readNote(latest()), start, end }, at), true);
    if (typing) el.setSelectionRange(start, end);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.nativeEvent.isComposing) return;
    const tool = TOOLS.find((t) => t.shift === e.shiftKey && (t.key === e.key.toLowerCase() || t.key === e.code.replace('Digit', '')));
    if (!tool) return;
    e.preventDefault();
    apply(tool);
  }

  const isOn = (tool: Tool) => (tool.kind === 'list' ? isList(selected, tool.name) : hasStyle(styles, tool.name));
  return { note, formatted, hasChecks, isOn, change, finishComposing, apply, tickAt, onKeyDown };
}

export const TOOLS = [
  { kind: 'style', name: 'bold', label: 'Bold', key: 'b', shift: false },
  { kind: 'style', name: 'italic', label: 'Italic', key: 'i', shift: false },
  { kind: 'style', name: 'underline', label: 'Underline', key: 'u', shift: false },
  { kind: 'style', name: 'strike', label: 'Strikethrough', key: 'x', shift: true },
  { kind: 'style', name: 'highlight', label: 'Highlight', key: 'h', shift: true },
  { kind: 'list', name: 'bullet', label: 'Bullets', key: '8', shift: true },
  { kind: 'list', name: 'number', label: 'Numbered list', key: '7', shift: true },
  { kind: 'list', name: 'check', label: 'Checkboxes', key: '9', shift: true },
] as const satisfies (Tool & { label: string; key: string; shift: boolean })[];
