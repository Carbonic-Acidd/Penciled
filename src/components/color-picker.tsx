import { useState } from 'react';

type Named = { id: string; name: string; hex: string };

/** Saved colors first, then any one-off color; optionally save the current color with a name. */
export function ColorPicker(props: {
  value: string | null;
  onChange: (hex: string | null) => void;
  saved: Named[];
  onSave?: (name: string, hex: string) => Promise<void>;
  allowNone?: boolean;
}) {
  const { value, onChange, saved, onSave, allowNone } = props;
  const [name, setName] = useState('');
  return (
    <div className="color-picker">
      {saved.map((c) => (
        <button key={c.id} type="button" className="swatch" aria-pressed={value === c.hex} style={{ background: c.hex }} title={c.name} onClick={() => onChange(c.hex)}>
          {c.name}
        </button>
      ))}
      <input type="color" aria-label="Custom color" value={value ?? '#64748b'} onChange={(e) => onChange(e.target.value)} />
      {allowNone && value && <button type="button" className="link" onClick={() => onChange(null)}>No color</button>}
      {onSave && value && !saved.some((c) => c.hex === value) && (
        <span className="save-color">
          <input placeholder="Name to save this color" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" disabled={!name.trim()} onClick={() => onSave(name.trim(), value).then(() => setName(''))}>Save color</button>
        </span>
      )}
    </div>
  );
}
