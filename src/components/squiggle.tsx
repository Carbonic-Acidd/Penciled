/** Loading state: the logo's graphite squiggle drawing itself. Shows nothing for the first 300ms. */
export function Squiggle({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="squiggle" role="status">
      <svg viewBox="0 0 72 24" aria-hidden>
        <path d="M3 18c10-1 20-4 30-6s9 1 4 5c-3 3 1 3 8 1s16-5 24-6" />
      </svg>
      <span>{label}…</span>
    </div>
  );
}
