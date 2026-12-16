import { useState } from 'react';

type Named = { id: string; name: string; hex: string };

// A few preset colors so a class or event never has to start from the system picker.
export const PRESETS = ['#2563eb', '#16a34a', '#db2777', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#64748b'];
const PRESET_NAMES = ['Blue', 'Green', 'Pink', 'Orange', 'Purple', 'Teal', 'Mustard', 'Slate'];

/** Saved colors first, then presets and any one-off color; optionally save the current color with a name. */
export function ColorPicker(props: {
  value: string | null;
  onChange: (hex: string | null) => void;
  saved: Named[];
  onSave?: (name: string, hex: string) => Promise<void>;
  allowNone?: boolean;
}) {
  const { value, onChange, saved, onSave, allowNone } = props;
  const [name, setName] = useState('');
  const [naming, setNaming] = useState(false);
  const presets = PRESETS.filter((p) => !saved.some((c) => c.hex === p));
  const custom = !!value && !saved.some((c) => c.hex === value) && !PRESETS.includes(value);
  return (
    <div className="color-picker" role="group" aria-label="Color">
      {allowNone && (
        <button type="button" className="swatch" aria-pressed={!value} onClick={() => onChange(null)}>
          <span className="color-dot" style={{ background: 'none', border: '1.5px dashed var(--ink-faint)' }} />None
        </button>
      )}
      {saved.map((c) => (
        <button key={c.id} type="button" className="swatch" aria-pressed={value === c.hex} onClick={() => onChange(c.hex)}>
          <span className="color-dot" style={{ background: c.hex }} />{c.name}
        </button>
      ))}
      {presets.map((hex) => (
        <button key={hex} type="button" className="swatch" aria-label={PRESET_NAMES[PRESETS.indexOf(hex)]} aria-pressed={value === hex} onClick={() => onChange(hex)}>
          <span className="color-dot" style={{ background: hex }} />
        </button>
      ))}
      <label className={`custom-color${custom ? ' on' : ''}`} style={{ ['--c' as string]: value ?? undefined, margin: 0 }} title="Any color">
        <input type="color" aria-label="Any color" value={value ?? '#64748b'} onChange={(e) => onChange(e.target.value)} />
      </label>
      {onSave && value && !saved.some((c) => c.hex === value) && (
        naming ? (
          <span className="save-color">
            <input autoFocus aria-label="Color name" placeholder="Name, e.g. Parties…" value={name} onChange={(e) => setName(e.target.value)} />
            <button type="button" className="btn small" disabled={!name.trim()} onClick={() => onSave(name.trim(), value).then(() => (setName(''), setNaming(false)))}>Save</button>
          </span>
        ) : (
          <button type="button" className="text-button" onClick={() => setNaming(true)}>Save this color…</button>
        )
      )}
    </div>
  );
}
