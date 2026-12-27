import { useRef, type TouchEvent } from 'react';

const caretIn = (target: EventTarget) => (target instanceof HTMLTextAreaElement ? `${target.selectionStart}-${target.selectionEnd}` : '');

const isZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;

export function useSwipe(onSwipe: (by: 1 | -1) => void) {
  const start = useRef<{ x: number; y: number; caret: string } | null>(null);
  return {
    onTouchStart: (e: TouchEvent) => {
      const inside = e.currentTarget.contains(e.target as Node);
      start.current = inside && e.touches.length === 1 && !isZoomed() ? { x: e.touches[0].clientX, y: e.touches[0].clientY, caret: caretIn(e.target) } : null;
    },
    onTouchEnd: (e: TouchEvent) => {
      const from = start.current;
      start.current = null;
      if (!from) return;
      const dx = e.changedTouches[0].clientX - from.x;
      const dy = e.changedTouches[0].clientY - from.y;
      const mostlySideways = Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy);
      if (mostlySideways && caretIn(e.target) === from.caret) onSwipe(dx < 0 ? 1 : -1);
    },
  };
}
