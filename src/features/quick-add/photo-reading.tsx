import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { linesIn, type PhotoLine } from './photo-lines';

const WORDS = {
  a: [30, 'M1 12C5 11 9 0 7 1S3 9 4 14C5 11 7 7 9 8S8 13 10 14S14 8 16 8S15 13 17 14S20 9 22 9S22 14 24 14S27 12 29 11'],
  b: [23, 'M1 9C3 7 5 8 4 10S1 14 2 14S7 8 9 8S7 13 9 14S13 8 14 9S13 14 15 14S19 12 22 10'],
  c: [37, 'M1 13C3 10 5 7 6 8S4 14 6 14S11 7 13 8S10 13 12 14C14 14 18 2 20 2S16 11 17 14S21 9 23 8S24 13 26 14S29 8 31 8S32 12 33 13S35 13 36 11'],
  d: [20, 'M8 8C5 8 1 11 3 13S8 11 9 8C8 11 7 14 9 14S12 11 13 10S13 14 15 14S17 13 19 11'],
  e: [28, 'M1 13C3 10 5 7 6 8S5 14 7 14S11 9 13 8C11 13 9 18 7 19S7 15 11 13S16 14 18 14S20 9 22 8S22 13 24 13S26 12 27 11'],
  f: [15, 'M1 13C3 9 5 7 6 8S4 14 6 14S9 9 10 9S10 13 11 14S12 14 14 12'],
} as const;
type Word = keyof typeof WORDS;

const PAGES: [Word[], Word[]][][] = [
  [[['a', 'c', 'd'], ['b', 'e']], [['c', 'e', 'f'], ['d', 'a']], [['a', 'b', 'd'], ['f', 'c']], [['e', 'c'], ['b', 'd', 'f']]],
  [[['c', 'a'], ['d', 'f', 'b']], [['b', 'd', 'a', 'f'], ['e', 'c']], [['e', 'a', 'd'], ['a', 'f']], [['c', 'f', 'b'], ['d', 'b']]],
  [[['a', 'e', 'b'], ['c', 'f']], [['d', 'c', 'd'], ['a', 'b']], [['c', 'b', 'f'], ['e', 'f']], [['a', 'd', 'e'], ['f', 'a']]],
];

const GAP = 7;
const ROW_S = 1.5;
const LINE_UNITS = 116;
const HURRY = 20;

const HIGHLIGHTS = [
  'M2 6C14 3 27 6 41 4S70 2 84 3L99 2 96 7 99 11 97 16C82 15 68 18 52 16S22 19 8 18L1 19 3 13 1 10Z',
  'M1 4 17 3C33 5 46 1 62 3S88 4 98 5L96 10 100 17C86 19 74 15 58 17S30 15 14 17L3 16 4 11Z',
  'M3 3C20 6 37 3 55 5S83 3 97 1L99 8 97 14C84 14 70 17 54 16S24 17 2 19L4 12 1 8Z',
];

function Highlight({ line: { x, y, w, h }, shape, at }: { line: PhotoLine; shape: number; at: number }) {
  return (
    <svg
      className="copied-highlight"
      viewBox="0 0 100 20"
      preserveAspectRatio="none"
      style={{ left: `${x - 2}%`, top: `${y - h * 0.25}%`, width: `${w + 4}%`, height: `${h * 1.5}%`, animationDelay: `${at}s` }}
    >
      <path d={HIGHLIGHTS[shape % HIGHLIGHTS.length]} />
    </svg>
  );
}

function Line({ words, at, lasts, className }: { words: Word[]; at: number; lasts: number; className: string }) {
  const starts = words.map((_, i) => words.slice(0, i).reduce((x, w) => x + WORDS[w][0] + GAP, 0));
  const width = starts[words.length - 1] + WORDS[words[words.length - 1]][0];
  return (
    <span className={`copied-line ${className}`} style={{ width: `${(width / LINE_UNITS) * 100}%` }}>
      <svg viewBox={`0 0 ${width} 20`}>
        {words.map((w, i) => (
          <path
            key={i}
            d={WORDS[w][1]}
            transform={`translate(${starts[i]})`}
            pathLength={100}
            style={{ animationDelay: `${at + (starts[i] / width) * lasts}s`, animationDuration: `${(WORDS[w][0] / width) * lasts}s` }}
          />
        ))}
      </svg>
      <span className="copied-carry" style={{ animationDelay: `${at}s`, animationDuration: `${lasts}s` }}>
        <svg className="copied-pencil" viewBox="0 0 30 30">
          <path className="copied-wood" d="M1 29 4 19l7 7z" />
          <path className="copied-body" d="M4 19 19 4l7 7-15 15z" />
          <path className="copied-rubber" d="m19 4 2-2q2-1 4 1l2 2q2 2 1 4l-2 2z" />
          <path className="copied-lead" d="m1 29 1.3-4 2.7 2.7z" />
        </svg>
      </span>
    </span>
  );
}

export function PhotoReading({ photo, found }: { photo: string | null; found: boolean[] | null }) {
  const [page, setPage] = useState(0);
  const [lines, setLines] = useState<PhotoLine[] | null>(null);
  const ink = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!found) return;
    for (const path of ink.current?.querySelectorAll('path') ?? []) path.getAnimations().forEach((a) => a.updatePlaybackRate(HURRY));
  }, [found]);
  const rows = PAGES[page % PAGES.length];
  const shown = found?.length ?? rows.length;
  const marked = lines && rows.flatMap((_, i) => (i < lines.length ? [lines[(page * rows.length + i) % lines.length]] : []));
  return (
    <div className={`copied-stage${found ? ' copied-done' : ''}`}>
      <div className="copied-side">
        <div className={`copied-print${lines ? ' copied-landed' : ''}`} aria-hidden>
          <span className="copied-frame">
            {photo && <img src={`data:image/jpeg;base64,${photo}`} alt="" width={120} height={160} onLoad={(e) => setLines(linesIn(e.currentTarget))} />}
            {marked && (
              <span className="copied-marks" key={page}>
                {marked.map((line, i) => <Highlight key={i} line={line} shape={page + i} at={0.1 + i * ROW_S} />)}
              </span>
            )}
          </span>
        </div>
        <p role="status">Reading your photo…</p>
      </div>
      <div className="copied-paper" aria-hidden />
      <div className="copied-page" aria-hidden>
        {(lines || found) && (
          <>
            <div
              key={page}
              ref={ink}
              className="copied-ink"
              onAnimationEnd={(e) => {
                if (e.target === e.currentTarget && !found) setPage(page + 1);
              }}
            >
              {rows.map(([title, date], i) => (
                <div className={`copied-row${i < shown ? '' : ' copied-spare'}`} key={i}>
                  <Line className="copied-title" words={title} at={0.4 + i * ROW_S} lasts={0.62} />
                  <Line className="copied-date" words={date} at={1.08 + i * ROW_S} lasts={0.46} />
                </div>
              ))}
            </div>
            <span className="copied-eraser" key={`eraser-${page}`} />
          </>
        )}
        {rows.map((_, i) => (
          <svg className={`copied-box${i < shown ? '' : ' copied-spare'}`} key={i} viewBox="0 0 22 22" style={{ '--copied-i': i } as CSSProperties}>
            <path d="M4 3.5c4-1 10-.5 14 0 1.5 4 1 10 .5 14.5-4 1-10 1-14.5.5C3 14 3 8 3.5 4" />
            {found?.[i] && <path className="copied-tick" d="m6 11 4 5c3-6 6-10 11-13" pathLength={100} />}
          </svg>
        ))}
      </div>
    </div>
  );
}
