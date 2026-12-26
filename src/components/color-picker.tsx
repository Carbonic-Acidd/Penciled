import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { cleanHex, hexToHsv, hsvToHex, type Hsv } from '../lib/color';

const YELLOW = '#fcd056';

type Named = { id: string; name: string; hex: string };

export function useColorWheel() {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = () => {
    const active = document.activeElement;
    if (active === document.body || panel.current?.contains(active)) toggle.current?.focus();
    setOpen(false);
  };
  return { open, setOpen, toggle, panel, close };
}

export function ColorPicker(props: {
  value: string | null;
  automatic?: string;
  onChange: (hex: string | null) => void;
  saved: Named[];
  onSave?: (name: string, hex: string) => Promise<void>;
  autoFocus?: boolean;
}) {
  const { value, automatic, onChange, saved, onSave, autoFocus } = props;
  const { open, setOpen, toggle, panel, close } = useColorWheel();
  const isSaved = (hex: string) => saved.some((c) => c.hex === hex);
  const [custom, setCustom] = useState<string | null>(null);
  if (value && value !== custom && value !== automatic && !isSaved(value)) setCustom(value);
  const swatches = [
    ...(automatic && !isSaved(automatic) ? [{ id: 'automatic', name: 'Automatic', hex: automatic }] : []),
    ...(custom && custom !== automatic && !isSaved(custom) ? [{ id: 'custom', name: 'Custom', hex: custom }] : []),
    ...saved,
  ];
  return (
    <>
      <div className="color-picker" role="group" aria-label="Color">
        <button ref={toggle} type="button" className="swatch" autoFocus={autoFocus} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="color-dot rainbow" />Choose a color
        </button>
        {swatches.map((c) => (
          <button key={c.id} type="button" className="swatch" aria-pressed={value === c.hex} onClick={() => onChange(value === c.hex ? null : c.hex)}>
            <span className="color-dot" style={{ '--c': c.hex } as CSSProperties} />{c.name}
          </button>
        ))}
      </div>
      {open && (
        <ColorWheel
          panel={panel}
          initial={value ?? custom ?? YELLOW}
          onUse={(hex) => (onChange(hex), close())}
          onCancel={close}
          onSave={onSave && ((name, hex) => onSave(name, hex).then(() => (onChange(hex), close())))}
        />
      )}
    </>
  );
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Hue around the wheel, saturation out from the white center, brightness on the slider; a live preview of the result. */
export function ColorWheel({ panel, initial = YELLOW, onUse, onCancel, onSave }: {
  panel?: RefObject<HTMLDivElement | null>;
  initial?: string;
  onUse?: (hex: string) => void;
  onCancel: () => void;
  onSave?: (name: string, hex: string) => Promise<void>;
}) {
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(initial));
  const [hexText, setHexText] = useState(initial);
  const [name, setName] = useState('');
  // A ref, not just state: a fast double tap lands before the re-render that disables the button.
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const wheel = useRef<HTMLDivElement>(null);
  const hex = hsvToHex(hsv);
  const set = (next: Hsv) => (setHsv(next), setHexText(hsvToHex(next)));

  function pick(e: PointerEvent<HTMLDivElement>) {
    const box = wheel.current!.getBoundingClientRect();
    const r = box.width / 2;
    const dx = e.clientX - box.left - r;
    const dy = e.clientY - box.top - r;
    // Clockwise from the top, the way the conic gradient is drawn.
    set({ ...hsv, h: (Math.atan2(dx, -dy) * 180) / Math.PI + (dx < 0 ? 360 : 0), s: clamp(Math.hypot(dx, dy) / r, 0, 1) });
  }

  function keys(e: KeyboardEvent) {
    const step = e.shiftKey ? 15 : 5;
    const moves: Record<string, Partial<Hsv>> = {
      ArrowRight: { h: (hsv.h + step) % 360 }, ArrowLeft: { h: (hsv.h - step + 360) % 360 },
      ArrowUp: { s: clamp(hsv.s + step / 100, 0, 1) }, ArrowDown: { s: clamp(hsv.s - step / 100, 0, 1) },
    };
    if (!moves[e.key]) return;
    e.preventDefault();
    set({ ...hsv, ...moves[e.key] });
  }

  function onEnter(e: KeyboardEvent, act: () => void) {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    act();
  }

  async function save() {
    if (saving.current || !onSave || !name.trim()) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      await onSave(name.trim(), hex);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const rad = (hsv.h * Math.PI) / 180;
  const thumb = { left: `${50 + Math.sin(rad) * hsv.s * 50}%`, top: `${50 - Math.cos(rad) * hsv.s * 50}%` };
  return (
    <div ref={panel} className="color-wheel-panel" style={{ '--c': hex } as CSSProperties}>
      <div className="color-wheel-row">
        <div
          ref={wheel}
          className="color-wheel"
          role="slider"
          tabIndex={0}
          aria-label="Hue and saturation (arrow keys)"
          aria-valuenow={Math.round(hsv.h)}
          aria-valuemin={0}
          aria-valuemax={359}
          aria-valuetext={`Hue ${Math.round(hsv.h)} degrees, saturation ${Math.round(hsv.s * 100)}%`}
          style={{ '--dim': 1 - hsv.v } as CSSProperties}
          onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), pick(e))}
          onPointerMove={(e) => e.buttons === 1 && pick(e)}
          onKeyDown={keys}
        >
          <span className="color-wheel-thumb" style={thumb} />
        </div>
        <div className="color-preview">
          <span className="color-preview-swatch" />
          <span className="chip color-preview-chip">How it looks on the calendar</span>
          <label className="color-hex">
            Hex
            <input value={hexText} spellCheck={false} maxLength={7} onKeyDown={(e) => onEnter(e, () => { if (cleanHex(hexText)) onUse?.(hex); })} onChange={(e) => {
              setHexText(e.target.value);
              const clean = cleanHex(e.target.value);
              if (clean) setHsv(hexToHsv(clean));
            }} />
          </label>
        </div>
      </div>
      <label className="color-brightness">
        Brightness
        <input type="range" min={0} max={100} value={Math.round(hsv.v * 100)} style={{ '--full': hsvToHex({ ...hsv, v: 1 }) } as CSSProperties}
          onKeyDown={(e) => onEnter(e, () => onUse?.(hex))} onChange={(e) => set({ ...hsv, v: Number(e.target.value) / 100 })} />
      </label>
      {onUse && (
        <div className="color-wheel-actions">
          <button type="button" className="btn primary small" onClick={() => onUse(hex)}>Use this color</button>
          <button type="button" className="btn small" onClick={onCancel}>Cancel</button>
        </div>
      )}
      {onSave && (
        <div className={`save-color${onUse ? '' : ' alone'}`}>
          <input aria-label="Name to save this color as" placeholder="Name it to save, e.g. Clubs" value={name} onKeyDown={(e) => onEnter(e, () => void save())} onChange={(e) => (setName(e.target.value), setError(''))} />
          <button type="button" className={`btn small${onUse ? '' : ' primary'}`} disabled={!name.trim() || busy} onClick={() => void save()}>{onUse ? 'Save and use' : 'Save color'}</button>
          {!onUse && <button type="button" className="btn small" onClick={onCancel}>Cancel</button>}
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
