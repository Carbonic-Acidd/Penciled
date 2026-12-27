import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../components/icon';
import { OWN_KEYS, useMediaQuery } from '../../lib/use-media-query';
import { NAME_MAX, type ScratchTab, type TabEdit } from './scratch-tabs';
import { dragTabs } from './tab-drag';

export const TAB_COLORS = [
  { name: 'Yellow', hex: '#fcd056' },
  { name: 'Orange', hex: '#f0a35e' },
  { name: 'Pink', hex: '#f09a92' },
  { name: 'Purple', hex: '#b79bd9' },
  { name: 'Blue', hex: '#84b4dc' },
  { name: 'Green', hex: '#93c08a' },
];

export type PadTabsProps = {
  tabs: ScratchTab[];
  selected: ScratchTab;
  readOnly: boolean;
  onSelect: (tab: ScratchTab) => void;
  onOpen: (tab: ScratchTab) => void;
  onAdd: () => void;
  onEdit: (tab: ScratchTab, changes: TabEdit) => void;
  onRemove: (tab: ScratchTab) => void;
  onMove: (id: string, to: number) => void;
  children: ReactNode;
};

const PEEK = 44;

const paint = (color: string | null) => (color ? { '--c': color } as CSSProperties : undefined);

export function PadTabs({ tabs, selected, readOnly, onSelect, onOpen, onAdd, onEdit, onRemove, onMove, children }: PadTabsProps) {
  const [editing, setEditing] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const ownKeys = useMediaQuery(OWN_KEYS);
  const plain = tabs.length === 1 && !selected.color;

  const selectedTab = () => list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
  const placePencil = useCallback(() => {
    const on = selectedTab();
    const edit = pencil.current;
    if (on && edit) edit.style.transform = `translateX(${on.offsetLeft + on.offsetWidth - edit.offsetWidth}px)`;
  }, []);
  const place = useCallback(() => {
    const box = strip.current;
    const on = selectedTab();
    if (!box || !on) return;
    placePencil();
    const before = Math.max(0, on.offsetLeft - PEEK);
    const after = Math.min(before, on.offsetLeft + on.offsetWidth + PEEK - box.clientWidth);
    if (box.scrollLeft > before) box.scrollLeft = before;
    else if (box.scrollLeft < after) box.scrollLeft = after;
  }, [placePencil]);

  const order = tabs.map((t) => t.id).join();
  useLayoutEffect(placePencil, [placePencil, order]);
  useLayoutEffect(place, [place, selected.id, selected.name, tabs.length]);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(place);
    ro.observe(strip.current!);
    ro.observe(list.current!);
    return () => ro.disconnect();
  }, [place]);

  const moving = useRef({ readOnly, onMove, selectedId: selected.id });
  useLayoutEffect(() => {
    moving.current = { readOnly, onMove, selectedId: selected.id };
  });
  useEffect(() => dragTabs(
    { strip: strip.current!, list: list.current!, pencil: pencil.current! },
    () => !moving.current.readOnly,
    (id, to) => {
      flushSync(() => moving.current.onMove(id, to));
      if (id === moving.current.selectedId) place();
    },
  ), [place]);

  function arrows(e: KeyboardEvent<HTMLElement>) {
    const at = tabs.indexOf(selected);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (e.shiftKey && step) {
      e.preventDefault();
      if (readOnly) return;
      flushSync(() => onMove(selected.id, at + step));
      return place();
    }
    const to = { ArrowRight: (at + 1) % tabs.length, ArrowLeft: (at - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onSelect(tabs[to]);
    e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[to].focus();
  }

  function toggleEditing() {
    flushSync(() => setEditing(!editing));
    if (editing || ownKeys) return;
    nameField.current?.focus();
    nameField.current?.select();
  }

  function finishEditing() {
    setEditing(false);
    pencil.current?.focus();
  }

  function remove(tab: ScratchTab) {
    setEditing(false);
    onRemove(tab);
  }

  return (
    <div className={`pad${plain ? ' plain' : ''}`} style={paint(selected.color)} data-color={selected.color ?? undefined} data-editing={editing || undefined}>
      <div className="dividers">
        <div className="divider-strip" ref={strip}>
          <div className="divider-list" role="tablist" aria-label="Notes" ref={list}>
            {tabs.map((t) => (
              <button key={t.id} data-tab={t.id} type="button" className="divider" style={paint(t.color)} data-color={t.color ?? undefined} role="tab" aria-selected={t.id === selected.id} tabIndex={t.id === selected.id ? 0 : -1} aria-keyshortcuts="Shift+ArrowLeft Shift+ArrowRight" onClick={() => onOpen(t)} onKeyDown={arrows}>
                <span>{t.name}</span>
              </button>
            ))}
          </div>
          <button type="button" className="divider-edit" ref={pencil} aria-label="Edit tab" aria-expanded={editing && !readOnly} aria-disabled={readOnly} onClick={readOnly ? undefined : toggleEditing}>
            <span><Icon name="edit" size={15} /></span>
          </button>
        </div>
        <button type="button" className="icon-button divider-add" data-keeps-keys aria-label="New tab" aria-disabled={readOnly} onClick={readOnly ? undefined : onAdd}><Icon name="plus" size={18} /></button>
      </div>
      <div className="pad-view">
        <div className="pad-page" role="tabpanel" aria-label={selected.name}>
          {editing && !readOnly && <TabEditor key={`edit-${selected.id}`} tab={selected} nameField={nameField} canRemove={tabs.length > 1} onEdit={onEdit} onRemove={remove} onDone={finishEditing} />}
          {children}
        </div>
      </div>
    </div>
  );
}

type TabEditorProps = Pick<PadTabsProps, 'onEdit' | 'onRemove'> & {
  tab: ScratchTab;
  nameField: RefObject<HTMLInputElement | null>;
  canRemove: boolean;
  onDone: () => void;
};

function TabEditor({ tab, nameField, canRemove, onEdit, onRemove, onDone }: TabEditorProps) {
  const [name, setName] = useState(tab.name);
  return (
    <div className="pad-edit">
      <input ref={nameField} className="pad-name" aria-label="Tab name" value={name} maxLength={NAME_MAX} autoComplete="off" enterKeyHint="done" onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
        e.preventDefault();
        onDone();
      }} onChange={(e) => {
        const typed = [...e.target.value].slice(0, NAME_MAX).join('');
        setName(typed);
        if (typed.trim()) onEdit(tab, { name: typed.trim() });
      }} />
      {canRemove && <button type="button" className="icon-button pad-delete" aria-label="Delete tab" title="Delete tab" onClick={() => onRemove(tab)}><Icon name="eraser" /></button>}
      <div className="pad-colors" role="group" aria-label="Tab color">
        <button type="button" className="pad-color none" aria-label="No color" aria-pressed={!tab.color} onClick={() => onEdit(tab, { color: null })}>
          <span>{!tab.color && <Icon name="check" size={16} />}</span>
        </button>
        {TAB_COLORS.map((c) => (
          <button key={c.hex} type="button" className="pad-color" aria-label={c.name} aria-pressed={tab.color === c.hex} style={paint(c.hex)} onClick={() => onEdit(tab, { color: c.hex })}>
            <span>{tab.color === c.hex && <Icon name="check" size={16} />}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
