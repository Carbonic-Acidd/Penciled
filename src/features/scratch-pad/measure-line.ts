const COPIED = ['font', 'letter-spacing', 'word-spacing', 'text-indent', 'text-transform', 'tab-size', 'padding', 'line-height', 'overflow-wrap', 'word-break'];

export type Row = { top: number; left: number; width: number };

export function measureLines(el: HTMLTextAreaElement) {
  const style = getComputedStyle(el);
  const height = parseFloat(style.lineHeight);
  const mirror = document.createElement('div');
  mirror.setAttribute('aria-hidden', 'true');
  for (const name of COPIED) mirror.style.setProperty(name, style.getPropertyValue(name));
  Object.assign(mirror.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '0', boxSizing: 'border-box', whiteSpace: 'pre-wrap', width: `${el.clientWidth}px` });
  el.after(mirror);
  const origin = () => mirror.getBoundingClientRect();
  const scale = origin().width / el.clientWidth || 1;
  const rowTop = (rect: DOMRect) => {
    const padding = parseFloat(style.paddingTop);
    return padding + Math.floor(((rect.top + rect.height / 2 - origin().top) / scale - padding) / height) * height;
  };

  function at(caret: number) {
    const mark = document.createElement('span');
    const code = el.value.codePointAt(caret);
    const next = code === undefined || code === 10 ? '' : String.fromCodePoint(code);
    mark.textContent = next || '\u200b';
    mirror.replaceChildren(el.value.slice(0, caret), mark, el.value.slice(caret + next.length));
    return rowTop(mark.getClientRects()[0]);
  }

  function rows(from: number, to: number): Row[] {
    const text = document.createTextNode(el.value);
    mirror.replaceChildren(text);
    const range = document.createRange();
    range.setStart(text, from);
    range.setEnd(text, to);
    const byTop = new Map<number, { left: number; right: number }>();
    for (const rect of range.getClientRects()) {
      if (!rect.width) continue;
      const top = rowTop(rect);
      const left = (rect.left - origin().left) / scale;
      const right = (rect.right - origin().left) / scale;
      const row = byTop.get(top);
      byTop.set(top, { left: Math.min(left, row?.left ?? left), right: Math.max(right, row?.right ?? right) });
    }
    return [...byTop].map(([top, { left, right }]) => ({ top, left, width: right - left }));
  }

  return { at, rows, done: () => mirror.remove() };
}
