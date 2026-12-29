import { useEffect, useEffectEvent, useLayoutEffect, useState, type RefObject } from 'react';

const BULLET = /^\s*(?:(?:[-*•☐☒]|\d+\.)(?:\s+|$))?/;

export const asSentence = (text: string) => text.split('\n').map((line) => line.replace(BULLET, '').trim()).filter(Boolean).join('; ');

export function useHighlighted(field: RefObject<HTMLTextAreaElement | null>, note: string) {
  const [sentence, setSentence] = useState('');
  const read = useEffectEvent(() => {
    const el = field.current;
    const showing = document.activeElement === el || document.activeElement instanceof HTMLButtonElement;
    setSentence(el && showing ? asSentence(el.value.slice(el.selectionStart, el.selectionEnd)) : '');
  });

  useLayoutEffect(() => read(), [note]);

  useEffect(() => {
    const changed = () => read();
    const events = ['selectionchange', 'focusin', 'focusout'] as const;
    events.forEach((name) => document.addEventListener(name, changed));
    return () => events.forEach((name) => document.removeEventListener(name, changed));
  }, []);

  return sentence;
}
