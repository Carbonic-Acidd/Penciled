import { useEffect, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { showCaret } from '../../components/sketch-keyboard/show-caret';
import { OWN_KEYS, useMediaQuery } from '../../lib/use-media-query';
import { hasChecks, isListed, listEdit, outsideMarker, toggleBox, toggleChecklist, type Selected } from './checklist';

export function useChecklist(body: string, field: RefObject<HTMLTextAreaElement | null>, type: (body: string, alone?: boolean) => void) {
  const ownKeys = useMediaQuery(OWN_KEYS);
  const has = hasChecks(body);
  const [seen, setSeen] = useState<Selected>();
  const selected = seen?.body === body ? seen : { body, start: body.length, end: body.length };
  const listed = isListed(selected);

  useEffect(() => {
    let previous = { body: '', at: 0 };
    const keepOut = () => {
      const el = field.current;
      if (!el || document.activeElement !== el) return;
      const { value, selectionStart: start, selectionEnd: end } = el;
      setSeen({ body: value, start, end });
      if (start !== end) return;
      const at = outsideMarker(value, start, previous);
      previous = { body: value, at };
      if (at !== start) el.setSelectionRange(at, at);
    };
    document.addEventListener('selectionchange', keepOut);
    return () => document.removeEventListener('selectionchange', keepOut);
  }, [field]);

  function write(next: string, start: number, end: number, alone = false) {
    const el = field.current;
    if (!el) return;
    const scroll = el.scrollTop;
    const typing = document.activeElement === el;
    flushSync(() => type(next, alone));
    el.scrollTo({ top: scroll });
    if (!typing) return;
    el.setSelectionRange(start, end);
    setSeen({ body: next, start, end });
  }

  function change(el: HTMLTextAreaElement) {
    const edit = listEdit(body, el.value, el.selectionStart);
    if (!edit) return type(el.value);
    write(edit.body, edit.caret, edit.caret);
    showCaret(el);
  }

  function make() {
    const el = field.current;
    if (!el) return;
    const next = toggleChecklist({ body, start: el.selectionStart, end: el.selectionEnd });
    write(next.body, next.start, next.end, true);
    if (!ownKeys && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      el.setSelectionRange(next.start, next.end);
    }
    if (document.activeElement === el) showCaret(el);
  }

  function toggle(at: number) {
    const el = field.current;
    if (el) write(toggleBox(body, at), el.selectionStart, el.selectionEnd);
  }

  return { has, listed, change, make, toggle };
}
