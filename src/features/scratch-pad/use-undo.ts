import { useState, type KeyboardEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { showCaret } from '../../components/sketch-keyboard/show-caret';
import { plainText } from './note-format';
import { editTab, latestBody, type ScratchTab } from './scratch-tabs';
import { caretAfter, record, stepBack, stepForward, type History } from './undo-history';

export function useUndo(tab: ScratchTab | undefined, field: RefObject<HTMLTextAreaElement | null>) {
  const [histories, setHistories] = useState<Record<string, History | undefined>>({});
  const history = tab && histories[tab.id];
  const back = tab && stepBack(history, tab.body);
  const forward = tab && stepForward(history, tab.body);

  function type(body: string, alone = false) {
    if (!tab) return;
    const before = latestBody(tab);
    const at = Date.now();
    setHistories((all) => ({ ...all, [tab.id]: record(all[tab.id], before, body, at, alone ? 'replacing' : undefined) }));
    editTab(tab, { body });
  }

  function go(to: History | undefined) {
    const el = field.current;
    if (!tab || !to || !el) return;
    const before = el.value;
    let { selectionStart: start, selectionEnd: end } = el;
    flushSync(() => {
      setHistories((all) => ({ ...all, [tab.id]: to }));
      editTab(tab, { body: to.text });
    });
    if (document.activeElement !== el) return;
    const text = plainText(to.text);
    if (text !== before) start = end = caretAfter(before, text);
    el.setSelectionRange(start, end);
    showCaret(el);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.nativeEvent.isComposing) return;
    const key = e.key.toLowerCase();
    if (key !== 'z' && !(key === 'y' && e.ctrlKey)) return;
    e.preventDefault();
    go(key === 'y' || e.shiftKey ? forward : back);
  }

  return { type, latest: () => (tab ? latestBody(tab) : ''), onKeyDown, undo: back && (() => go(back)), redo: forward && (() => go(forward)) };
}
