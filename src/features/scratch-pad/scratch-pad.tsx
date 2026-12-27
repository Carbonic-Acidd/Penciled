import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { showCaret } from '../../components/sketch-keyboard/show-caret';
import { Toast } from '../../components/toast';
import { OFFLINE_EDIT, useOnline } from '../../lib/online';
import { OWN_KEYS, useMediaQuery } from '../../lib/use-media-query';
import { useProfile } from '../../lib/use-profile';
import { useSwipe } from '../../lib/use-swipe';
import { Checks } from './checks';
import { PadTabs } from './pad-tabs';
import { addTab, editTab, flushTabs, moveTab, refreshTabs, removeTab, useScratchTabs, type ScratchTab } from './scratch-tabs';
import { useChecklist } from './use-checklist';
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
  const checklist = useChecklist(selected?.body ?? '', text, typing.type);

  useEffect(() => (userId ? () => void flushTabs(userId) : undefined), [userId]);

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
            <StepButton icon="checklist" label="Checklist" pressed={checklist.listed} onStep={offline ? undefined : checklist.make} />
            <StepButton icon="undo" label="Undo typing" onStep={offline ? undefined : typing.undo} />
            <StepButton icon="redo" label="Redo typing" onStep={offline ? undefined : typing.redo} />
          </div>
        </>}>
          <PadTabs tabs={tabs} selected={selected} readOnly={offline} onSelect={select} onOpen={openTab} onAdd={() => selectAndType(addTab(tabs))} onEdit={editTab} onRemove={remove} onMove={(id, to) => moveTab(tabs, id, to)}>
            <textarea
              ref={text}
              className="scratch"
              data-from={turn}
              data-list={checklist.has || undefined}
              {...swipe}
              aria-label="Scratch pad"
              placeholder="Anything to remember…"
              autoFocus
              inputMode={ownKeys ? 'none' : undefined}
              onFocus={(e) => caretToEnd(e.currentTarget)}
              value={selected.body}
              readOnly={offline}
              onChange={(e) => checklist.change(e.target)}
              onKeyDown={offline ? undefined : typing.onKeyDown}
            />
            {checklist.has && <Checks key={selected.id} field={text} body={selected.body} readOnly={offline} from={turn} onToggle={checklist.toggle} />}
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

function StepButton({ icon, label, pressed, onStep }: { icon: 'checklist' | 'undo' | 'redo'; label: string; pressed?: boolean; onStep?: () => void }) {
  return <button type="button" className="icon-button" aria-label={label} title={label} aria-disabled={!onStep} aria-pressed={pressed} onClick={onStep}><Icon name={icon} /></button>;
}
