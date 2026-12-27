import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { showCaret } from '../../components/sketch-keyboard/show-caret';
import { Toast } from '../../components/toast';
import { OFFLINE_EDIT, useOnline } from '../../lib/online';
import { OWN_KEYS, useMediaQuery } from '../../lib/use-media-query';
import { useProfile } from '../../lib/use-profile';
import { useSwipe } from '../../lib/use-swipe';
import { LineMargin } from './line-margin';
import { LineResult } from './line-result';
import { PadTabs } from './pad-tabs';
import { addTab, editTab, flushTabs, moveTab, refreshTabs, removeTab, useScratchTabs, type ScratchTab } from './scratch-tabs';
import { useLineAdd } from './use-line-add';
import { useUndo } from './use-undo';

const LAST_TAB = 'penciled.scratch-tab';

export function ScratchPad({ variant }: { variant: 'icon' | 'side' }) {
  const profile = useProfile();
  const userId = profile?.user_id;
  const { tabs, status, failure } = useScratchTabs(profile);
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [turn, setTurn] = useState<'next' | 'prev'>();
  const [removed, setRemoved] = useState<ScratchTab | null>(null);
  const [told, setTold] = useState<typeof failure>();
  const text = useRef<HTMLTextAreaElement>(null);
  const undoDelete = useRef<HTMLButtonElement>(null);
  const ownKeys = useMediaQuery(OWN_KEYS);
  const offline = !useOnline();
  const selected = tabs.find((t) => t.id === selectedId) ?? tabs[0];
  const typing = useUndo(selected, text);
  const lineAdd = useLineAdd(userId, () => setRemoved(null));
  const tabOfMissed = lineAdd.missed?.tabId ?? '';

  useEffect(() => (userId ? () => void flushTabs(userId) : undefined), [userId]);

  const showingLines = useEffectEvent(() => lineAdd.showing());
  useEffect(() => (open ? showingLines() : undefined), [open]);

  useLayoutEffect(() => {
    const el = text.current;
    if (!el) return;
    replayAnimation(el);
    el.scrollTop = 0;
  }, [selected?.id]);

  function select(tab: ScratchTab, from?: 'next' | 'prev') {
    setSelectedId(tab.id);
    if (tab.id !== selected?.id) setTurn(from);
    localStorage.setItem(LAST_TAB, tab.id);
  }

  function openPad() {
    if (userId) refreshTabs(userId);
    setSelectedId(localStorage.getItem(LAST_TAB) ?? '');
    setTurn(undefined);
    setRemoved(null);
    setTold(failure);
    setOpen(true);
  }

  function close() {
    if (userId) void flushTabs(userId);
    setOpen(false);
  }

  function undoLine(e: MouseEvent<HTMLButtonElement>) {
    const el = text.current;
    if (el && e.currentTarget === document.activeElement) {
      const { selectionStart, selectionEnd } = el;
      el.focus({ preventScroll: true });
      el.setSelectionRange(selectionStart, selectionEnd);
    }
    lineAdd.undo();
  }

  function openMissed(tabId: string) {
    localStorage.setItem(LAST_TAB, tabId);
    openPad();
  }

  function selectAndType(tab: ScratchTab, from?: 'next' | 'prev') {
    flushSync(() => select(tab, from));
    const el = text.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    caretToEnd(el);
  }

  const openTab = ownKeys ? select : selectAndType;
  const swipe = useSwipe((by) => {
    const tab = tabs[tabs.indexOf(selected) + by];
    if (!tab) return;
    const from = by === 1 ? 'next' : 'prev';
    const active = document.activeElement;
    if (!offline && active?.matches('input, textarea')) {
      selectAndType(tab, from);
      if (text.current) showCaret(text.current);
      return;
    }
    if (ownKeys && active instanceof HTMLElement) active.blur();
    openTab(tab, from);
  });

  function remove(tab: ScratchTab) {
    const at = tabs.indexOf(tab);
    select(tabs[at + 1] ?? tabs[at - 1]);
    removeTab(tab);
    lineAdd.dismiss();
    flushSync(() => setRemoved(tab));
    undoDelete.current?.focus();
  }

  function undoRemove(tab: ScratchTab) {
    editTab(tab, {});
    setRemoved(null);
    selectAndType(tab);
  }

  return (
    <>
      {variant === 'icon' ? (
        <button type="button" className="icon-button scratch-trigger" aria-label="Scratch pad" disabled={!selected} onClick={openPad}><Icon name="note" /></button>
      ) : (
        <button type="button" className="side-link" disabled={!selected} onClick={openPad}><Icon name="note" />Scratch pad</button>
      )}
      {open && selected && (
        <Modal title="Scratch pad" onClose={close} head={<>
          <h2>Scratch pad</h2>
          <div className="pad-undo" data-keeps-keys onMouseDown={(e) => e.preventDefault()}>
            <StepButton icon="undo" label="Undo typing" onStep={offline ? undefined : typing.undo} />
            <StepButton icon="redo" label="Redo typing" onStep={offline ? undefined : typing.redo} />
          </div>
        </>}>
          <PadTabs tabs={tabs} selected={selected} readOnly={offline} onSelect={select} onOpen={openTab} onAdd={() => selectAndType(addTab(tabs))} onEdit={editTab} onRemove={remove} onMove={(id, to) => moveTab(tabs, id, to)}>
            <div className="scratch-page">
              <textarea
                ref={text}
                className="scratch"
                data-from={turn}
                {...swipe}
                aria-label="Scratch pad"
                placeholder="Anything to remember…"
                autoFocus
                inputMode={ownKeys ? 'none' : undefined}
                onFocus={(e) => caretToEnd(e.currentTarget)}
                value={selected.body}
                readOnly={offline}
                onChange={(e) => typing.type(e.target.value)}
                onKeyDown={offline ? undefined : typing.onKeyDown}
              />
              <LineMargin field={text} tabId={selected.id} body={selected.body} offline={offline} lineAdd={lineAdd} />
            </div>
          </PadTabs>
          <div className="pad-foot">
            <div className="pad-removed" aria-live="polite">
              {removed && !offline && <>Deleted {removed.name}. <button ref={undoDelete} type="button" className="text-button" data-keeps-keys onClick={() => undoRemove(removed)}>Undo</button></>}
            </div>
            <LineResult note={lineAdd.note} offline={offline} onUndo={undoLine} />
            <p className="save-state" role="status">{status === 'saving' ? 'Saving…' : status === 'failed' ? 'Not saved. Check your connection.' : offline ? OFFLINE_EDIT : 'Saved'}</p>
          </div>
        </Modal>
      )}
      {variant === 'side' && failure && failure !== told && !open && (
        <Toast onClose={() => setTold(failure)} action={{ label: 'Open', onClick: openPad }}>
          <span>Your note couldn’t be saved. Open it to try again.</span>
        </Toast>
      )}
      {variant === 'side' && lineAdd.missed && !open && (
        <Toast lane="handed-back" onClose={lineAdd.seen} action={{ label: 'Open', onClick: () => openMissed(tabOfMissed) }}>
          <span>{lineAdd.missed.message}</span>
        </Toast>
      )}
    </>
  );
}

function caretToEnd(el: HTMLTextAreaElement) {
  el.setSelectionRange(el.value.length, el.value.length);
}

function replayAnimation(el: HTMLElement) {
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
}

function StepButton({ icon, label, onStep }: { icon: 'undo' | 'redo'; label: string; onStep?: () => void }) {
  return <button type="button" className="icon-button" aria-label={label} title={label} aria-disabled={!onStep} onClick={onStep}><Icon name={icon} /></button>;
}
