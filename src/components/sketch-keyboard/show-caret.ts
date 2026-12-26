const LONGEST_WORD = 30;

export function showCaret(el: HTMLElement) {
  if (!(el instanceof HTMLTextAreaElement) || el.scrollHeight <= el.clientHeight) return;
  const { lineHeight, fontSize, paddingBottom } = getComputedStyle(el);
  const wordEnd = el.selectionEnd + el.value.slice(el.selectionEnd, el.selectionEnd + LONGEST_WORD).search(/\s|$/);
  const upToCaret = el.cloneNode() as HTMLTextAreaElement;
  upToCaret.removeAttribute('id');
  upToCaret.value = el.value.slice(0, wordEnd);
  upToCaret.style.cssText += `;position:absolute;visibility:hidden;width:${el.offsetWidth}px;height:0;min-height:0`;
  el.after(upToCaret);
  const bottom = upToCaret.scrollHeight - parseFloat(paddingBottom);
  upToCaret.remove();
  const top = bottom - (parseFloat(lineHeight) || parseFloat(fontSize) * 1.5);
  el.scrollTop = Math.max(bottom - el.clientHeight, Math.min(el.scrollTop, top));
}
