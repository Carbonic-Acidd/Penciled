import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Icon } from '../../components/icon';
import { findLine, lineAt, sameLine, type SentLine } from './line-sentence';
import { measureLines, type Row } from './measure-line';
import type { useLineAdd } from './use-line-add';

type Mark = 'add' | 'sending' | 'added';
type Props = { field: RefObject<HTMLTextAreaElement | null>; tabId: string; body: string; offline: boolean; lineAdd: ReturnType<typeof useLineAdd> };
type Placed = {
  box: { top: number; left: number; width: number; height: number };
  sentence: string;
  nth: number;
  top: number;
  away?: number;
  wash: Row[];
};

const LABEL: Record<Mark, string> = { add: 'Add this line to the calendar', sending: 'Adding this line to the calendar', added: 'This line is on the calendar' };

export function LineMargin({ field, tabId, body, offline, lineAdd }: Props) {
  const { sending, added, busy, send } = lineAdd;
  const [placed, setPlaced] = useState<Placed | null>(null);
  const [washing, setWashing] = useState<SentLine | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const washes = useRef<HTMLDivElement>(null);
  const latest = sending ?? added.at(-1);
  const washLine = latest && washing && latest.tabId === tabId && sameLine(latest, washing) ? washing : null;

  const scroll = useEffectEvent(() => {
    const el = field.current;
    if (!el) return;
    for (const layer of [page.current, washes.current]) if (layer) layer.style.transform = `translateY(${-el.scrollTop}px)`;
  });

  const place = useEffectEvent(() => {
    const el = field.current;
    if (!el) return;
    const lines = measureLines(el);
    const line = lineAt(el.value, el.selectionEnd);
    const parked = sending ?? added.findLast((l) => l.tabId === tabId && findLine(el.value, l.sentence, l.nth));
    const sent = parked?.tabId === tabId && !sameLine(parked, { tabId, ...line }) ? findLine(el.value, parked.sentence, parked.nth) : undefined;
    const washed = washLine ? findLine(el.value, washLine.sentence, washLine.nth) : undefined;
    setPlaced({
      box: { top: el.offsetTop + el.clientTop, left: el.offsetLeft + el.clientLeft, width: el.clientWidth, height: el.clientHeight },
      sentence: line.sentence,
      nth: line.nth,
      top: lines.at(el.selectionEnd),
      away: sent && lines.rows(sent.from, sent.to).at(-1)?.top,
      wash: washed ? lines.rows(washed.from, washed.to) : [],
    });
    lines.done();
  });

  useLayoutEffect(() => {
    place();
    scroll();
  }, [body, tabId, sending, added, washLine]);

  useEffect(() => {
    const el = field.current;
    if (!el) return;
    let shown = true;
    const measure = () => shown && place();
    const scrolled = () => scroll();
    const moved = () => document.activeElement === el && place();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    document.addEventListener('selectionchange', moved);
    el.addEventListener('scroll', scrolled);
    void document.fonts.ready.then(measure);
    return () => {
      shown = false;
      resized.disconnect();
      document.removeEventListener('selectionchange', moved);
      el.removeEventListener('scroll', scrolled);
    };
  }, [field]);

  if (!placed) return null;
  const line = { tabId, sentence: placed.sentence, nth: placed.nth };
  const mark: Mark = sending && sameLine(sending, line) ? 'sending' : added.some((l) => sameLine(l, line)) ? 'added' : 'add';
  const off = offline || busy || mark === 'added';
  return (
    <>
      <div className="line-layer line-washes" style={placed.box} aria-hidden>
        <div ref={washes}>
          {placed.wash.map((row, i) => (
            <span key={`${washLine?.nth}-${washLine?.sentence}-${i}`} className="line-wash" data-sent={!sending || undefined} style={{ top: row.top, left: row.left - 4, width: row.width + 8, animationDelay: `${i * 80}ms` }} />
          ))}
        </div>
      </div>
      <div className="line-layer line-margin" style={placed.box}>
        <div ref={page}>
          {placed.away !== undefined && (
            <span className="line-add line-stamp" style={{ transform: `translateY(${placed.away}px)` }} aria-hidden>
              <Chip mark={sending ? 'sending' : 'added'} />
            </span>
          )}
          {placed.sentence && (
            <button
              key={tabId}
              type="button"
              className="line-add"
              style={{ transform: `translateY(${placed.top}px)` }}
              data-keeps-keys
              aria-label={offline ? 'Add this line to the calendar (offline)' : LABEL[mark]}
              title={LABEL[mark]}
              aria-disabled={off}
              aria-busy={mark === 'sending'}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (off) return;
                setWashing(line);
                send(line);
              }}
            >
              <Chip mark={mark} />
            </button>
          )}
        </div>
      </div>
    </>
  );
}

function Chip({ mark }: { mark: Mark }) {
  return (
    <span className="line-chip" data-mark={mark}>
      {mark === 'sending' ? (
        <svg className="squig" width={20} height={20} viewBox="0 0 30 30" aria-hidden><path d="M4 18c3-1 4-8 8-8s3 9 7 9 4-7 7-8" /></svg>
      ) : (
        <Icon key={mark} name={mark === 'added' ? 'check' : 'calendarPlus'} size={17} />
      )}
    </span>
  );
}
