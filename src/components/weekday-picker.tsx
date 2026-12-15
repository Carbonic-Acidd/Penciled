const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function WeekdayPicker({ value, onChange }: { value: number[]; onChange: (days: number[]) => void }) {
  return (
    <span className="weekdays">
      {NAMES.map((n, d) => (
        <label key={d} className="toggle">
          <input
            type="checkbox"
            checked={value.includes(d)}
            onChange={() => onChange(value.includes(d) ? value.filter((x) => x !== d) : [...value, d].sort())}
          />
          {n}
        </label>
      ))}
    </span>
  );
}
