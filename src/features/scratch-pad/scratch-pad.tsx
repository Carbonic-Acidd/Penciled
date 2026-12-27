import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { showCaret } from '../../components/sketch-keyboard/show-caret';
import { Toast } from '../../components/toast';
import { OFFLINE_EDIT, useOnline } from '../../lib/online';
import { OWN_KEYS, useMediaQuery } from '../../lib/use-media-query';
import { useProfile } from '../../lib/use-profile';
import { usePadStrip } from './pad-strip';
import { PadTabs } from './pad-tabs';
import { addTab, editTab, flushTabs, moveTab, refreshTabs, removeTab, useScratchTabs, type ScratchTab } from './scratch-tabs';
import { useUndo } from './use-undo';

const LAST_TAB = 'penciled.scratch-tab';

export function ScratchPad({ variant }: { variant: 'icon' | 'side' }) {
  const profile = useProfile();
  const userId = profile?.user_id;
  const { tabs, status, failure } = useScratchTabs(profile);
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [slid, setSlid] = useState(false);
  const [removed, setRemoved] = useState<ScratchTab | null>(null);
  const [told, setTold] = useState<typeof failure>();
  const text = useRef<HTMLTextAreaElement>(null);
  const undoDelete = useRef<HTMLButtonElement>(null);
  const ownKeys = useMediaQuery(OWN_KEYS);
  const offline = !useOnline();
  const selected = tabs.find((t) => t.id === selectedId) ?? tabs[0];
  const typing = useUndo(selected, text);

  useEffect(() => (userId ? () => void flushTabs(userId) : undefined), [userId]);

  useLayoutEffect(() => {
    const el = text.current;
    if (!el) return;
    replayAnimation(el);
    el.scrollTop = 0;
  }, [selected?.id]);

  function select(tab: ScratchTab, bySlide = false) {
    setSelectedId(tab.id);
    if (tab.id !== selected?.id) setSlid(bySlide);
    localStorage.setItem(LAST_TAB, tab.id);
  }

  function openPad() {
    if (userId) refreshTabs(userId);
    setSelectedId(localStorage.getItem(LAST_TAB) ?? '');
    setSlid(false);
    setRemoved(null);
    setTold(failure);
    setOpen(true);
  }

  function close() {
    if (userId) void flushTabs(userId);
    setOpen(false);
  }

  function selectAndType(tab: ScratchTab, bySlide = false) {
    flushSync(() => select(tab, bySlide));
    const el = text.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    caretToEnd(el);
  }

  function switchTo(tab: ScratchTab) {
    if (ownKeys) flushSync(() => select(tab, true));
    else selectAndType(tab, true);
  }

  const slide = usePadStrip(text, {
    shown: open && !!selected,
    offline,
    tabs,
    selected,
    swipeTo: (tab) => {
      const active = document.activeElement;
      if (!offline && active?.matches('input, textarea')) {
        selectAndType(tab, true);
        if (text.current) showCaret(text.current);
        return;
      }
      if (ownKeys && active instanceof HTMLElement) active.blur();
      switchTo(tab);
    },
  });

  function remove(tab: ScratchTab) {
    const at = tabs.indexOf(tab);
    select(tabs[at + 1] ?? tabs[at - 1]);
    removeTab(tab);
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
          <PadTabs tabs={tabs} selected={selected} readOnly={offline} onSelect={(tab) => slide(tab, () => flushSync(() => select(tab, true)))} onOpen={(tab) => slide(tab, () => switchTo(tab))} onAdd={() => selectAndType(addTab(tabs))} onEdit={editTab} onRemove={remove} onMove={(id, to) => moveTab(tabs, id, to)}>
            <textarea
              ref={text}
              className="scratch"
              data-slid={slid || undefined}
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
          </PadTabs>
          <div className="pad-foot">
            <div className="pad-removed" aria-live="polite">
              {removed && !offline && <>Deleted {removed.name}. <button ref={undoDelete} type="button" className="text-button" data-keeps-keys onClick={() => undoRemove(removed)}>Undo</button></>}
            </div>
            <p className="save-state" role="status">{status === 'saving' ? 'Saving…' : status === 'failed' ? 'Not saved. Check your connection.' : offline ? OFFLINE_EDIT : 'Saved'}</p>
          </div>
        </Modal>
      )}
      {variant === 'side' && failure && failure !== told && !open && (
        <Toast onClose={() => setTold(failure)} action={{ label: 'Open', onClick: openPad }}>
          <span>Your note couldn’t be saved. Open it to try again.</span>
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
