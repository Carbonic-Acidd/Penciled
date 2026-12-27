import { lineSpan, type NoteLine } from '../../lib/open-note';

function heightUpTo(el: HTMLTextAreaElement, end: number) {
  const copy = el.cloneNode() as HTMLTextAreaElement;
  copy.removeAttribute('id');
  copy.value = el.value.slice(0, end);
  const overflow = el.scrollHeight > el.clientHeight ? 'auto' : 'hidden';
  copy.style.cssText += `;position:absolute;visibility:hidden;overflow-y:${overflow};width:${el.offsetWidth}px;height:0;min-height:0`;
  el.after(copy);
  const height = copy.scrollHeight;
  copy.remove();
  return height;
}

export function showLine(el: HTMLTextAreaElement, line: NoteLine) {
  const span = lineSpan(el.value, line);
  if (!span) return;
  const [start, end] = span;
  const top = start ? heightUpTo(el, start - 1) : 0;
  const height = heightUpTo(el, end) - top;
  el.setSelectionRange(end, end);
  el.scrollTop = Math.max(0, top - el.clientHeight / 3);
  el.style.setProperty('--found-top', `${top}px`);
  el.style.setProperty('--found-height', `${height}px`);
  el.setAttribute('data-found', '');
}
