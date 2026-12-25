import { useState, type CSSProperties, type KeyboardEvent } from 'react';
import { NAME_MAX, type ScratchTab, type TabEdit } from './scratch-tabs';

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
};

export function PadTabs({ tabs, selected, readOnly, onSelect, onOpen, onAdd, onEdit, onRemove }: PadTabsProps) {
  const [editing, setEditing] = useState(false);

  function arrows(e: KeyboardEvent<HTMLElement>) {
    const at = tabs.indexOf(selected);
    const to = { ArrowRight: (at + 1) % tabs.length, ArrowLeft: (at - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onSelect(tabs[to]);
    e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[to].focus();
  }

  return (
    <>
      <div role="tablist" aria-label="Notes">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={t.id === selected.id} tabIndex={t.id === selected.id ? 0 : -1} onClick={() => onOpen(t)} onKeyDown={arrows}>{t.name}</button>
        ))}
      </div>
      <button type="button" aria-label="New tab" disabled={readOnly} onClick={onAdd}>+</button>
      <button type="button" aria-label="Edit tab" aria-expanded={editing} disabled={readOnly} onClick={() => setEditing(!editing)}>Edit</button>
      {editing && <TabEditor key={selected.id} tab={selected} canRemove={tabs.length > 1} onEdit={onEdit} onRemove={onRemove} />}
    </>
  );
}

function TabEditor({ tab, canRemove, onEdit, onRemove }: { tab: ScratchTab; canRemove: boolean } & Pick<PadTabsProps, 'onEdit' | 'onRemove'>) {
  const [name, setName] = useState(tab.name);
  return (
    <div>
      <input aria-label="Tab name" value={name} maxLength={NAME_MAX} onChange={(e) => {
        setName(e.target.value);
        if (e.target.value.trim()) onEdit(tab, { name: e.target.value.trim() });
      }} />
      <div role="group" aria-label="Tab color">
        <button type="button" aria-label="No color" aria-pressed={!tab.color} onClick={() => onEdit(tab, { color: null })} />
        {TAB_COLORS.map((c) => (
          <button key={c.hex} type="button" aria-label={c.name} aria-pressed={tab.color === c.hex} style={{ '--c': c.hex } as CSSProperties} onClick={() => onEdit(tab, { color: c.hex })} />
        ))}
      </div>
      {canRemove && <button type="button" onClick={() => onRemove(tab)}>Delete tab</button>}
    </div>
  );
}
