import { useRef, type TouchEvent } from 'react';

export function useSwipe(onSwipe: (by: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => {
      const inside = e.currentTarget.contains(e.target as Node);
      start.current = inside ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    },
    onTouchEnd: (e: TouchEvent) => {
      const from = start.current;
      start.current = null;
      if (!from) return;
      const dx = e.changedTouches[0].clientX - from.x;
      const dy = e.changedTouches[0].clientY - from.y;
      const mostlySideways = Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy);
      if (mostlySideways) onSwipe(dx < 0 ? 1 : -1);
    },
  };
}
