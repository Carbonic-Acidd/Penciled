import type { CSSProperties, KeyboardEvent, MouseEvent } from 'react';

const focusItem = (e: MouseEvent) => {
  e.preventDefault();
  const item = e.currentTarget.previousElementSibling;
  if (item instanceof HTMLElement) item.focus({ preventScroll: true });
};

export const tickKey = (onToggle: () => void) => ({
  'aria-keyshortcuts': 'X',
  onKeyDown: (e: KeyboardEvent) => {
    if (e.key.toLowerCase() === 'x' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) onToggle();
  },
});

export function Tick({ done, onToggle, style }: { done: boolean; onToggle: () => void; style?: CSSProperties }) {
  return (
    <button type="button" className={`tick${done ? ' done' : ''}`} style={style} tabIndex={-1} aria-hidden="true" title={done ? 'Mark not done' : 'Mark done'} onMouseDown={focusItem} onClick={onToggle}>
      <svg viewBox="0 0 24 24">
        <path className="tick-box" d="M5.2 5.6C9.5 4.7 14.8 4.9 18.9 5.2C19.6 9.6 19.3 14.6 18.8 18.9C14.4 19.4 9.3 19.5 5 18.7C4.5 14.4 4.7 9.8 5.2 5.6Z" />
        <path className="tick-mark" d="M8.2 11.6C9.7 12.8 10.7 14.3 11.4 16C13.2 11.8 16.2 7.6 20.8 3.8" />
      </svg>
    </button>
  );
}
