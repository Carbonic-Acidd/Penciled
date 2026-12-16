/** The ring on a due item, in its color (`--c` from the parent). When done, a charcoal tick is drawn over it. */
export function CheckRing({ done, className = '' }: { done: boolean; className?: string }) {
  return (
    <span className={`ring${className ? ` ${className}` : ''}`} aria-hidden>
      {done && (
        <svg className="tick" viewBox="0 0 24 24">
          <path d="M5 13.5l4.2 4.3L20 5.5" pathLength={30} />
        </svg>
      )}
    </span>
  );
}
