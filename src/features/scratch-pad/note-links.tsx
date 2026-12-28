import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../components/icon';
import { findLinks, togglePlain, type NoteLink } from './find-links';
import type { ScratchTab } from './scratch-tabs';

const LINE_SLACK = 4;
const TAP_SLACK = 10;

type Point = Pick<MouseEvent, 'clientX' | 'clientY'>;

const linkUnder = (lines: HTMLElement | null, { clientX: x, clientY: y }: Point) =>
  [...lines?.querySelectorAll('a') ?? []].find((a) =>
    [...a.getClientRects()].some((r) => x >= r.left && x <= r.right && y >= r.top - LINE_SLACK && y <= r.bottom + LINE_SLACK));

export function useNoteLinks(tab: ScratchTab | undefined, field: RefObject<HTMLTextAreaElement | null>, onType: (body: string, how: { ownStep: boolean }) => void) {
  const lines = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState({ tabId: '', start: 0, end: 0 });
  const tabId = tab?.id;
  const body = tab?.body ?? '';
  const links = useMemo(() => findLinks(body), [body]);
  const atCaret = picked.tabId === tabId ? links.find((l) => l.start <= picked.start && picked.end <= l.end) : undefined;

  useEffect(() => {
    if (!tabId) return;
    const onSelection = () => {
      const el = field.current;
      if (el && el === document.activeElement) setPicked({ tabId, start: el.selectionStart, end: el.selectionEnd });
    };
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, [field, tabId]);

  useEffect(() => {
    let pressed: { link: HTMLAnchorElement; at: Point } | undefined;
    const onDown = (e: PointerEvent) => {
      const link = e.target === field.current ? linkUnder(lines.current, e) : undefined;
      pressed = link && { link, at: e };
    };
    const onClick = (e: globalThis.MouseEvent) => {
      const tap = pressed;
      pressed = undefined;
      const el = field.current;
      if (!tap || !el || el.selectionStart !== el.selectionEnd) return;
      if (Math.hypot(e.clientX - tap.at.clientX, e.clientY - tap.at.clientY) <= TAP_SLACK) tap.link.click();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('click', onClick, true);
    };
  }, [field]);

  function toggle(link: NoteLink) {
    const el = field.current;
    if (!el) return;
    const text = togglePlain(body, link);
    const caret = Math.max(link.start, link.end + text.length - body.length);
    flushSync(() => onType(text, { ownStep: true }));
    el.setSelectionRange(caret, caret);
  }

  return {
    lines,
    links,
    atCaret,
    toggle,
    fieldProps: {
      onMouseMove: (e: MouseEvent<HTMLTextAreaElement>) => {
        const link = linkUnder(lines.current, e);
        e.currentTarget.style.cursor = link ? 'pointer' : '';
        e.currentTarget.title = link?.href ?? '';
      },
    },
  };
}

type LinkLinesProps = { body: string; links: NoteLink[]; field: RefObject<HTMLTextAreaElement | null>; ref: RefObject<HTMLDivElement | null>; from?: 'next' | 'prev' };

export function LinkLines({ body, links, field, ref, from }: LinkLinesProps) {
  const live = links.filter((l) => !l.plain);
  const shown = live.length > 0;

  useLayoutEffect(() => {
    const el = field.current;
    const box = ref.current;
    if (!shown || !el || !box) return;
    const fit = () => {
      Object.assign(box.style, { left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.clientWidth}px`, height: `${el.clientHeight}px` });
      box.style.setProperty('--scrolled', `${-el.scrollTop}px`);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    el.addEventListener('scroll', fit);
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', fit);
    };
  }, [field, ref, shown, body]);

  if (!shown) return null;
  return (
    <div className="link-lines" data-from={from} ref={ref} aria-hidden="true">
      <div>
        {live.map((l, i) => [
          body.slice(live[i - 1]?.end ?? 0, l.start),
          <a key={l.start} href={l.href} target="_blank" rel="noopener noreferrer" tabIndex={-1}>{body.slice(l.start, l.end)}</a>,
        ])}
        {body.slice(live.at(-1)?.end)}
      </div>
    </div>
  );
}

export function LinkTools({ link, onToggle }: { link: NoteLink; onToggle?: () => void }) {
  return (
    <div className="link-tools" role="group" aria-label={`Link ${link.label}`} data-keeps-keys onMouseDown={(e) => e.preventDefault()}>
      {!link.plain && <a href={link.href} title={link.href} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} />{link.label}</a>}
      {onToggle && <button type="button" className="text-button" onClick={onToggle}>{link.plain ? 'Make it a link' : 'Not a link'}</button>}
    </div>
  );
}
