import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { hasStyle, pencilLine, readLines, STYLES, type Line, type Note } from './note-format';

type Rect = { left: number; top: number; width: number };
type Strike = { row: number; pieces: Rect[] };

const COPIED = ['font', 'fontVariantNumeric', 'letterSpacing', 'wordSpacing', 'textIndent', 'textTransform', 'tabSize', 'lineHeight', 'padding', 'whiteSpace', 'overflowWrap', 'wordBreak'] as const;
const DRAW_MS = 260;

type NotePageProps = {
  field: RefObject<HTMLTextAreaElement | null>;
  note: Note;
  shown: boolean;
  readOnly: boolean;
  from: 'next' | 'prev' | undefined;
  onTick: (at: number) => void;
};

export function NotePage({ field, note, shown, readOnly, from, onTick }: NotePageProps) {
  const frame = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const [strikes, setStrikes] = useState<Strike[]>([]);
  const [ticked, setTicked] = useState<{ row: number; text: string }>();
  const lines = useMemo(() => (shown ? readLines(note.text) : []), [note, shown]);

  useLayoutEffect(() => {
    const el = field.current!;
    const page = layer.current!;
    const follow = () => {
      page.style.transform = `translateY(${-el.scrollTop}px)`;
    };
    const measure = () => {
      const style = getComputedStyle(el);
      for (const property of COPIED) page.style[property] = style[property];
      Object.assign(frame.current!.style, { top: `${el.offsetTop}px`, left: `${el.offsetLeft}px`, width: `${el.clientWidth}px`, height: `${el.clientHeight}px` });
      page.style.minHeight = `${el.scrollHeight}px`;
      const origin = page.getBoundingClientRect();
      const scale = origin.width / page.offsetWidth || 1;
      setStrikes([...page.querySelectorAll<HTMLElement>('[data-done]')].map((words) => ({
        row: Number(words.dataset.done),
        pieces: [...words.getClientRects()].filter((r) => r.width > 1).map((r) => ({ left: (r.left - origin.left) / scale, top: (r.top + r.height / 2 - origin.top) / scale, width: r.width / scale })),
      })));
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
  }, [field, note, shown]);

  useEffect(() => {
    const el = field.current!;
    const boxes = () => [...frame.current!.querySelectorAll<HTMLButtonElement>('.check')];
    const boxAt = ({ clientX: x, clientY: y }: MouseEvent) => boxes().find((box) => {
      const r = box.getBoundingClientRect();
      return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
    });
    const keepCaret = (e: MouseEvent) => {
      if (boxAt(e)) e.preventDefault();
    };
    const tickTapped = (e: MouseEvent) => boxAt(e)?.click();
    const point = (e: MouseEvent) => {
      el.style.cursor = boxAt(e)?.ariaDisabled === 'false' ? 'pointer' : '';
    };
    const tickCaretLine = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || e.isComposing) return;
      e.preventDefault();
      const row = readLines(el.value).findLastIndex((line) => line.at <= el.selectionStart);
      boxes().find((box) => box.dataset.row === String(row))?.click();
    };
    el.addEventListener('keydown', tickCaretLine);
    el.addEventListener('mousedown', keepCaret);
    el.addEventListener('click', tickTapped);
    el.addEventListener('mousemove', point);
    return () => {
      el.removeEventListener('keydown', tickCaretLine);
      el.removeEventListener('mousedown', keepCaret);
      el.removeEventListener('click', tickTapped);
      el.removeEventListener('mousemove', point);
      el.style.removeProperty('cursor');
    };
  }, [field]);

  function reveal(box: HTMLElement) {
    const el = field.current!;
    const { top, bottom } = box.getBoundingClientRect();
    const view = el.getBoundingClientRect();
    if (top < view.top) el.scrollBy({ top: top - view.top });
    else if (bottom > view.bottom) el.scrollBy({ top: bottom - view.bottom });
  }

  return (
    <div className="note-page" ref={frame} data-from={from}>
      <div className="note-words" ref={layer} hidden={!shown}>
        {lines.map((line, row) => {
          const fresh = ticked?.row === row && ticked.text === line.text;
          return (
            <span key={row} className={`note-line ${line.kind}${line.kind === 'done' && fresh ? ' just-ticked' : ''}`}>
              {line.mark && (
                <span className="note-mark">
                  {line.kind === 'bullet' && <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden><path d="M5.1.9c2.5-.1 4 1.7 3.9 4.1-.1 2.5-1.8 4.1-4.2 4-2.4-.1-3.9-1.8-3.8-4.1C1.1 2.5 2.7 1 5.1.9z" /></svg>}
                  {(line.kind === 'open' || line.kind === 'done') && (
                    <button
                      type="button"
                      className="check"
                      role="checkbox"
                      data-row={row}
                      data-keeps-keys
                      aria-checked={line.kind === 'done'}
                      aria-label={line.text.trim() || 'Empty item'}
                      aria-disabled={readOnly}
                      onFocus={(e) => reveal(e.currentTarget)}
                      onClick={() => {
                        if (readOnly) return;
                        setTicked(line.kind === 'open' ? { row, text: line.text } : undefined);
                        onTick(line.at);
                      }}
                    >
                      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
                        <path d="M3.4 3.6C7.8 2.9 12.4 3.3 16.5 3c.4 4.3.1 8.9.5 13.3-4.6.5-9 0-13.6.6C3 12.6 3.6 8 3.4 3.6z" />
                        {line.kind === 'done' && <path className="check-tick" d="M5.8 9.8l3.4 4C11.6 8.6 14.6 4.8 19 1.8" pathLength="1" />}
                      </svg>
                    </button>
                  )}
                  <span aria-hidden>{line.mark}</span>
                </span>
              )}
              <span aria-hidden data-done={line.kind === 'done' ? row : undefined}>{styledPieces(note, line)}</span>
              {row < lines.length - 1 && '\n'}
            </span>
          );
        })}
        {strikes.map(({ row, pieces }) => {
          const line = lines[row];
          if (line?.kind !== 'done') return null;
          const fresh = ticked?.row === row && ticked.text === line.text;
          const total = pieces.reduce((sum, piece) => sum + piece.width, 0);
          return pieces.map((piece, i) => {
            const before = pieces.slice(0, i).reduce((sum, p) => sum + p.width, 0);
            const timing = { '--after': `${(DRAW_MS * before) / total}ms`, '--draw': `${(DRAW_MS * piece.width) / total}ms` } as CSSProperties;
            return (
              <svg key={`${row}-${i}`} className={`check-strike${fresh ? ' just-ticked' : ''}`} width={piece.width} height="8" style={{ left: piece.left, top: piece.top - 3, ...timing }} aria-hidden>
                <path d={pencilLine(piece.width, row + i / 7)} pathLength="1" />
              </svg>
            );
          });
        })}
      </div>
    </div>
  );
}

function styledPieces({ styles }: Note, line: Line) {
  const first = line.at + line.mark.length;
  const pieces: { styles: number; text: string }[] = [];
  for (let i = 0; i < line.text.length; i++) {
    const last = pieces.at(-1);
    if (last?.styles === styles[first + i]) last.text += line.text[i];
    else pieces.push({ styles: styles[first + i], text: line.text[i] });
  }
  return pieces.map((piece, i) => (piece.styles ? <span key={i} className={STYLES.filter((style) => hasStyle(piece.styles, style)).map((style) => `is-${style}`).join(' ')}>{piece.text}</span> : piece.text));
}
