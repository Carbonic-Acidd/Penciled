import { useState, type KeyboardEvent } from 'react';
import { Icon } from '../../components/icon';
import { Modal } from '../../components/modal';
import { OWN_KEYS, useMediaQuery } from '../../lib/use-media-query';
import { useNow } from '../../lib/use-now';
import { describeZone, findZones, zoneTime } from './zones';

const SHOWN = 30;
const optionId = (i: number) => `zone-option-${i}`;
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function TimeZonePicker({ value, onPick }: { value: string; onPick: (zone: string) => void }) {
  const [open, setOpen] = useState(false);
  const now = useNow();
  const { city, name } = describeZone(value);
  return (
    <>
      <button type="button" className="pref-row zone-row" aria-haspopup="dialog" onClick={(e) => { e.currentTarget.focus(); setOpen(true); }}>
        <span className="pref-label">Time zone</span>
        <span className="zone-now">
          <span>{city}</span>
          <span className="pref-sub">{name}, {zoneTime(now, value)}</span>
        </span>
        <Icon name="right" size={16} />
      </button>
      {open && <ZoneSheet current={value} onPick={onPick} onClose={() => setOpen(false)} />}
    </>
  );
}

function ZoneSheet({ current, onPick, onClose }: { current: string; onPick: (zone: string) => void; onClose: () => void }) {
  const ownKeys = useMediaQuery(OWN_KEYS);
  const now = useNow();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const found = findZones(query, { current, device: deviceZone });
  const shown = found.slice(0, SHOWN);
  const highlighted = Math.min(active, shown.length - 1);

  const pick = (id: string) => {
    onClose();
    if (id !== current) onPick(id);
  };
  const highlight = (i: number) => {
    setActive(i);
    document.getElementById(optionId(i))?.scrollIntoView({ block: 'nearest' });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || !shown.length || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Enter' && ownKeys) e.currentTarget.blur();
    else if (e.key === 'Enter') pick(shown[highlighted].id);
    else highlight(Math.min(Math.max(highlighted + (e.key === 'ArrowDown' ? 1 : -1), 0), shown.length - 1));
  };

  const asked = query.trim();
  const count = `${found.length} time zone${found.length === 1 ? '' : 's'}`;
  const note = !found.length ? `Nothing matches “${asked}”. Try a big city near you.`
    : found.length > SHOWN ? `First ${SHOWN} of ${found.length}. Type more to narrow it down.` : '';

  return (
    <Modal title="Time zone" className="zone-sheet" onClose={onClose}>
      <input
        type="text"
        role="combobox"
        aria-label="Search time zones"
        aria-expanded={shown.length > 0}
        aria-controls="zone-list"
        aria-autocomplete="list"
        aria-activedescendant={shown.length ? optionId(highlighted) : undefined}
        placeholder="City, or a name like Eastern…"
        autoFocus
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        inputMode={ownKeys ? 'none' : undefined}
        value={query}
        onChange={(e) => { setQuery(e.target.value); highlight(0); }}
        onKeyDown={onKeyDown}
      />
      <ul id="zone-list" className="zone-list" role="listbox" aria-label="Time zones">
        {shown.map((zone, i) => (
          <li key={zone.id} id={optionId(i)} role="option" aria-selected={i === highlighted} onClick={() => pick(zone.id)}>
            <span className="zone-place">
              <span className="zone-city">
                {zone.city}
                {zone.id === current && <><Icon name="check" size={16} /><span className="sr-only">, current</span></>}
              </span>
              <span className="pref-sub">{[zone.name, zone.includes && `includes ${zone.includes}`, zone.city === describeZone(deviceZone).city && 'this device'].filter(Boolean).join(', ')}</span>
            </span>
            <span className="zone-time">{zoneTime(now, zone.id)}</span>
          </li>
        ))}
      </ul>
      <p className={note ? 'zone-note' : 'sr-only'} role="status">{note || (asked && count)}</p>
    </Modal>
  );
}
