import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { pencilLine, readLines, toggleBox, type Line } from './checklist';

type Rect = { left: number; top: number; width: number; height: number };
type Item = Line & { row: number; top: number; mark: Rect; words: Rect[] };
type Layout = { items: Item[]; line: number };

const COPIED = ['font', 'fontVariantNumeric', 'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform', 'tabSize', 'lineHeight', 'padding', 'whiteSpace', 'overflowWrap', 'wordBreak'] as const;
const DRAW_MS = 260;

export type ChecksProps = {
  field: RefObject<HTMLTextAreaElement | null>;
  body: string;
  readOnly: boolean;
  from: 'next' | 'prev' | undefined;
  onToggle: (at: number) => void;
};

export function Checks({ field, body, readOnly, from, onToggle }: ChecksProps) {
  const frame = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<Layout>({ items: [], line: 0 });
  const [ticked, setTicked] = useState<{ at: number; body: string }>();
  const lines = readLines(body);

  useLayoutEffect(() => {
    const el = field.current!;
    const follow = () => {
      layer.current!.style.transform = `translateY(${-el.scrollTop}px)`;
    };
    const measure = () => {
      const copy = mirror.current!;
      const style = getComputedStyle(el);
      for (const property of COPIED) copy.style[property] = style[property];
      copy.style.width = `${el.clientWidth}px`;
      Object.assign(frame.current!.style, { top: `${el.offsetTop}px`, left: `${el.offsetLeft}px`, width: `${el.clientWidth}px`, height: `${el.clientHeight}px` });
      const origin = copy.getBoundingClientRect();
      const scale = origin.width / copy.offsetWidth || 1;
      const rect = (r: DOMRect): Rect => ({ left: (r.left - origin.left) / scale, top: (r.top - origin.top) / scale, width: r.width / scale, height: r.height / scale });
      const line = parseFloat(style.lineHeight);
      const spans = [...copy.querySelectorAll<HTMLElement>('[data-line]')];
      const items = spans.map((span) => {
        const row = Number(span.dataset.line);
        const [mark, words] = span.children;
        const box = rect(mark.getBoundingClientRect());
        const top = Math.round((box.top + box.height / 2) / line - 0.5) * line;
        return { ...readLines(el.value)[row], row, top, mark: box, words: [...words.getClientRects()].map(rect).filter((r) => r.width > 1) };
      });
      setLayout({ items, line });
      follow();
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    resized.observe(el.parentElement!);
    document.fonts.addEventListener('loadingdone', measure);
    el.addEventListener('scroll', follow, { passive: true });
    return () => {
      resized.disconnect();
      document.fonts.removeEventListener('loadingdone', measure);
      el.removeEventListener('scroll', follow);
    };
  }, [field, body]);

  useEffect(() => {
    const el = field.current!;
    const boxAt = ({ clientX: x, clientY: y }: MouseEvent) =>
      [...frame.current!.querySelectorAll<HTMLButtonElement>('.check')].find((b) => {
        const r = b.getBoundingClientRect();
        return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
      });
    const keepCaret = (e: MouseEvent) => {
      if (boxAt(e)) e.preventDefault();
    };
    const tick = (e: MouseEvent) => boxAt(e)?.click();
    const point = (e: MouseEvent) => {
      el.style.cursor = boxAt(e)?.ariaDisabled === 'false' ? 'pointer' : '';
    };
    const tickCaretLine = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || e.isComposing) return;
      e.preventDefault();
      const items = readLines(el.value).filter((l) => l.check !== 'none');
      const at = items.findIndex((l) => el.selectionStart >= l.at && el.selectionStart <= l.at + 2 + l.text.length);
      frame.current!.querySelectorAll<HTMLButtonElement>('.check')[at]?.click();
    };
    el.addEventListener('keydown', tickCaretLine);
    el.addEventListener('mousedown', keepCaret);
    el.addEventListener('click', tick);
    el.addEventListener('mousemove', point);
    return () => {
      el.removeEventListener('keydown', tickCaretLine);
      el.removeEventListener('mousedown', keepCaret);
      el.removeEventListener('click', tick);
      el.removeEventListener('mousemove', point);
      el.style.removeProperty('cursor');
    };
  }, [field]);

  function reveal({ top }: Item) {
    const el = field.current!;
    el.scrollTo({ top: Math.max(top + layout.line - el.clientHeight, Math.min(el.scrollTop, top)) });
  }

  return (
    <div className="checks" ref={frame} data-from={from}>
      <div className="checks-layer" ref={layer}>
        <div className="checks-mirror" ref={mirror} aria-hidden>
          {lines.map((l, i) => (
            <span key={i}>
              {l.check === 'none' ? l.text : <span data-line={i}><span>{body.slice(l.at, l.at + 2)}</span><span>{l.text}</span></span>}
              {i < lines.length - 1 && '\n'}
            </span>
          ))}
        </div>
        {layout.items.map((item) => {
          const done = item.check === 'done';
          const fresh = ticked?.at === item.at && ticked.body === body;
          const total = item.words.reduce((sum, w) => sum + w.width, 0);
          return (
            <div key={item.row} className={fresh ? 'tick-line just-ticked' : 'tick-line'}>
              {done && item.words.map((w, i) => <div key={i} className="check-veil" style={place(w)} />)}
              {done && item.words.map((w, i) => {
                const before = item.words.slice(0, i).reduce((sum, r) => sum + r.width, 0);
                const timing = { '--after': `${(DRAW_MS * before) / total}ms`, '--draw': `${(DRAW_MS * w.width) / total}ms` } as CSSProperties;
                return (
                  <svg key={i} className="check-strike" width={w.width} height="8" style={{ left: w.left, top: w.top + w.height / 2 - 3, ...timing }} aria-hidden>
                    <path d={pencilLine(w.width, item.row + i / 7)} pathLength="1" />
                  </svg>
                );
              })}
              <div className="check-cover" style={{ left: item.mark.left, top: item.top, width: item.mark.width - 1, height: layout.line - 1 }} />
              <button
                type="button"
                className="check"
                role="checkbox"
                aria-checked={done}
                aria-label={item.text.trim() || 'Empty item'}
                aria-disabled={readOnly}
                data-keeps-keys
                style={{ top: item.top, width: item.mark.left + item.mark.width, height: layout.line }}
                onFocus={() => reveal(item)}
                onClick={() => {
                  if (readOnly) return;
                  setTicked(done ? undefined : { at: item.at, body: toggleBox(body, item.at) });
                  onToggle(item.at);
                }}
              >
                <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden style={{ left: item.mark.left }}>
                  <path className="tick-box" d="M3.4 3.6C7.8 2.9 12.4 3.3 16.5 3c.4 4.3.1 8.9.5 13.3-4.6.5-9 0-13.6.6C3 12.6 3.6 8 3.4 3.6z" />
                  {done && <path className="check-tick" d="M5.8 9.8l3.4 4C11.6 8.6 14.6 4.8 19 1.8" pathLength="1" />}
                </svg>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const place = ({ left, top, width, height }: Rect): CSSProperties => ({ left, top, width, height });
