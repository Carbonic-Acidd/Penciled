const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Seven round toggles, S M T W T F S. */
export function WeekdayPicker({ value, onChange }: { value: number[]; onChange: (days: number[]) => void }) {
  return (
    <div className="weekdays" role="group" aria-label="Days">
      {NAMES.map((n, d) => (
        <button
          key={d}
          type="button"
          aria-label={n}
          aria-pressed={value.includes(d)}
          onClick={() => onChange(value.includes(d) ? value.filter((x) => x !== d) : [...value, d].sort())}
        >
          {n[0]}
        </button>
      ))}
    </div>
  );
}
