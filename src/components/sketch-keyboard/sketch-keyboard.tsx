import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { ownWords } from '../../lib/own-words';
import { NOTHING_HEARD } from '../../lib/heard-level';
import { Icon } from '../icon';
import { Mic } from '../mic';
import { PAGES, type Page } from './keyboard-pages';
import { backspace, currentWord, deleteWord, doubleSpacePeriod, insert, moveCaret, punctuate, replaceWord, wantsCaps, type Field } from './keyboard-text';
import type { Lexicon } from './keyboard-words';
import { showCaret } from './show-caret';

type Words = typeof import('./keyboard-words');

/** Punctuation that ends a word: the mark pulls onto the word after a suggestion. */
const MARKS = new Set([',', '.', '!', '?', ':', ';']);
const REPEAT_AFTER = 400;
const REPEAT_EVERY = 65;
const WORDS_AFTER_MS = 1600;
const WORDS_AFTER_STEPS = 15;
const WORD_EVERY = 160;
const LOCK_TAP = 350;
const CARET_START = 10;
const CARET_STEP = 9;
/** A click this soon after one of our own pointer presses is that press's click, already handled. */
const CLICK_GUARD = 500;
/** Must match the inset of the drawn key (.sketch-keys .key::before) and the preview's size (.key-preview). */
const KEY_TOP = 4;
const EDGE = 17;
const BUBBLE_W = 50;
const BUBBLE_H = 58;

type Slot = { label: string; word: string };
type Slots = readonly (Slot | null)[];
const NO_SLOTS: Slots = [null, null, null];

/** The suggestion bar's three slots, kept outside React so that only the bar re-renders when they change. */
function slotStore() {
  let slots = NO_SLOTS;
  const subs = new Set<() => void>();
  const same = (a: Slot | null, b: Slot | null) => a === b || (!!a && !!b && a.label === b.label && a.word === b.word);
  return {
    get: () => slots,
    subscribe(f: () => void) {
      subs.add(f);
      return () => void subs.delete(f);
    },
    set(next: Slots) {
      if (next.every((s, i) => same(s, slots[i]))) return;
      slots = next;
      subs.forEach((f) => f());
    },
  };
}
type SlotStore = ReturnType<typeof slotStore>;

export type TypingField = HTMLInputElement | HTMLTextAreaElement;
/** The key right of space: Add (quick add: only with text), return (a new line), or done (puts the keys away). */
export type KeyAction = 'add' | 'return' | 'done';

export function openSystemKeyboard(el: TypingField, focus?: FocusOptions) {
  const { selectionStart, selectionEnd } = el;
  if (el.inputMode === 'none') el.removeAttribute('inputmode');
  el.blur();
  el.focus(focus);
  el.setSelectionRange(selectionStart, selectionEnd);
}

type Props = {
  input: RefObject<TypingField | null>;
  /** The field's new value, already written to the input (caret included); keep React's copy equal. */
  onText: (text: string) => void;
  action?: KeyAction;
  /** Add or done pressed, with the field's text. */
  onAction?: (text: string) => void;
  /** Absent without speech recognition in this browser (and in every field but quick add). */
  onMic?: () => void;
  onSystemKeyboard: () => void;
  listening?: boolean;
  heardAt?: RefObject<number>;
  /** Links, phone numbers and fields that turn off capitals or autocorrect: no automatic capitals or suggestions. */
  plain?: boolean;
  /** Opens on the 123 page and stays there (phone numbers). */
  numbers?: boolean;
};

const SILENT: RefObject<number> = { current: NOTHING_HEARD };

/**
 * Typing never re-renders the keys: touches are native listeners, and case, Shift and the press highlight are written
 * straight to the DOM. Only the suggestion bar and the sheet's own text state update per key.
 */
export const SketchKeyboard = memo(function SketchKeyboard({ input, onText, action = 'add', onAction, onMic, onSystemKeyboard, listening = false, heardAt = SILENT, plain = false, numbers = false }: Props) {
  const [page, setPage] = useState<Page>(numbers ? 'numbers' : 'letters');
  const [store] = useState(slotStore);
  const box = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const latest = useRef({ onText, action, onAction, onMic, onSystemKeyboard, listening, plain, numbers });
  useLayoutEffect(() => {
    latest.current = { onText, action, onAction, onMic, onSystemKeyboard, listening, plain, numbers };
    engine.current?.refresh();
  }, [onText, action, onAction, onMic, onSystemKeyboard, listening, plain, numbers]);
  useEffect(() => {
    const e = keyboardEngine({ box: box.current!, bubble: bubble.current!, input, props: latest, setPage, store, page: latest.current.numbers ? 'numbers' : 'letters' });
    engine.current = e;
    let alive = true;
    // The word list is a big download, so it loads only now, on a phone with the sheet open; until then no suggestions.
    void loadWords().then((w) => alive && w && e.setWords(w.words, w.lex));
    return () => {
      alive = false;
      engine.current = null;
      e.destroy();
    };
  }, [input, store]);
  useLayoutEffect(() => engine.current?.relayout(page), [page]);

  return (
    <div className="sketch-keys" ref={box} role="group" aria-label="Keyboard">
      <SuggestionBar store={store} />
      <Keys page={page} hasMic={!!onMic} listening={listening} heardAt={heardAt} action={action} />
      <div className="key-preview" ref={bubble} aria-hidden />
    </div>
  );
});

const SuggestionBar = memo(function SuggestionBar({ store }: { store: SlotStore }) {
  const slots = useSyncExternalStore(store.subscribe, store.get);
  return (
    <div className="key-bar" role="group" aria-label="Suggestions">
      {slots.map((s, i) => (
        <button
          key={i} type="button" className="slot" data-slot={i}
          aria-hidden={!s} tabIndex={s ? undefined : -1} aria-label={s?.word}
        >
          {s && <span>{s.label}</span>}
        </button>
      ))}
    </div>
  );
});

/** The keys themselves: rendered when the page (letters, symbols) or the mic changes, never while typing. */
const Keys = memo(function Keys({ page, hasMic, listening, heardAt, action }: { page: Page; hasMic: boolean; listening: boolean; heardAt: RefObject<number>; action: KeyAction }) {
  const rows = PAGES[page];
  const symbols = page !== 'letters';
  const keys = (row: string, inset = false) => [...row].map((c, i) => (
    <button
      key={c} type="button" data-ch={c} aria-label={c}
      className={`key${symbols ? '' : ' letter'}${inset && i === 0 ? ' edge-l' : ''}${inset && i === row.length - 1 ? ' edge-r' : ''}`}
    >
      {c}
    </button>
  ));
  return (
    <>
      <div className="key-row">{keys(rows[0])}</div>
      <div className="key-row">{keys(rows[1], !symbols)}</div>
      <div className="key-row">
        {symbols
          ? <button key="more" type="button" className="key special" data-k="more" aria-label={page === 'more' ? 'Numbers' : 'More symbols'}>{page === 'more' ? '123' : '#+='}</button>
          : <button key="shift" type="button" className="key special shift" data-k="shift" aria-label="Shift"><Icon name="up" size={20} /></button>}
        {keys(rows[2])}
        <button type="button" className="key special" data-k="del" aria-label="Delete">
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden><path d="M9 6h11v12H9l-6-6zM12.5 9.5l5 5M17.5 9.5l-5 5" /></svg>
        </button>
      </div>
      <div className="key-row">
        <button type="button" className="key special wide" data-k="mode" aria-label={symbols ? 'Letters' : 'Numbers and symbols'}>{symbols ? 'abc' : '123'}</button>
        <button type="button" className="key special" data-k="system" aria-label="Phone keyboard"><Icon name="globe" size={20} /></button>
        {hasMic && <button type="button" className={`key special${listening ? ' on' : ''}`} data-k="mic" aria-label={listening ? 'Done speaking' : 'Speak'}><Mic listening={listening} heardAt={heardAt} /></button>}
        <button type="button" className="key space" data-k="space" aria-label="Space">space</button>
        {/* aria-disabled rather than disabled, so a tap on it still lands on the keyboard (and keeps the field's focus). */}
        {action === 'add'
          ? <button type="button" className="key add" data-k="add" aria-label="Add" aria-disabled="true">Add<Icon name="up" size={17} /></button>
          : <button type="button" className="key special action" data-k="add" aria-label={action === 'return' ? 'Return' : 'Done'}>{action}</button>}
      </div>
    </>
  );
});

/** The word module and a lexicon with the user's own words (class names, recent event titles); null if it can't load.
 * Shared by every field for a minute, so going from field to field doesn't load it again (and kept words carry over). */
let loaded: { at: number; words: Promise<{ words: Words; lex: Lexicon } | null> } | null = null;
function loadWords(): Promise<{ words: Words; lex: Lexicon } | null> {
  if (!loaded || performance.now() - loaded.at > 60_000) {
    const words = Promise.all([import('./keyboard-words').catch(() => null), ownWords()]).then(([w, own]) => w && { words: w, lex: w.makeLexicon(own) });
    loaded = { at: performance.now(), words };
  }
  return loaded.words;
}

/** The word before the one at `from`, unless a sentence ends between them. */
function prevWord(value: string, from: number): string | undefined {
  return /([\p{L}\p{N}'’]+)[^\p{L}\p{N}'’.!?]*$/u.exec(value.slice(0, from))?.[1];
}

type Kind = 'ch' | 'space' | 'shift' | 'del' | 'mode' | 'more' | 'system' | 'mic' | 'add' | 'slot';
/** A key or suggestion slot with its box on screen (cached; the boxes tile the keyboard with no gaps). */
type Key = { el: HTMLElement; kind: Kind; ch: string; letter: boolean; l: number; t: number; r: number; b: number; cx: number };
type Press = {
  id: number;
  key: Key;
  x0: number;
  down: number;
  slot?: Slot;
  caret?: { anchor: number; steps: number };
  timer?: number;
  steps?: number;
};
type Engine = ReturnType<typeof keyboardEngine>;

function keyboardEngine({ box, bubble, input, props, setPage, store, page: startPage }: {
  box: HTMLDivElement;
  bubble: HTMLDivElement;
  input: RefObject<TypingField | null>;
  props: RefObject<Omit<Props, 'input'>>;
  setPage: (page: Page) => void;
  store: SlotStore;
  page: Page;
}) {
  let keys: Key[] = [];
  let slots: Key[] = [];
  let barBottom = -Infinity;
  let origin = { x: 0, y: 0, w: 0 };
  let measuredAt = -Infinity;
  let stale = true;
  const presses = new Map<number, Press>();
  const lit = new Map<HTMLElement, number>();
  let bubbleFor = -1;
  let shift: 'off' | 'once' | 'lock' = 'off';
  // Shift tapped off while it was on by itself: the next letter stays small.
  let autoOff = false;
  let lastShiftTap = -Infinity;
  let page = startPage;
  let symbolTyped = false;
  let words: Words | null = null;
  let lex: Lexicon | null = null;
  // The space a suggestion added, which punctuation pulls onto the word.
  let autoSpace: { value: string; at: number } | null = null;
  let written = '';
  let lastPointer = -Infinity;
  let frame = 0;
  let follow = false;
  let shown = { caps: false, lock: false, add: false, caret: false };
  let odds = { prefix: '\0', map: new Map<string, number>() };
  const timers: number[] = [];

  const listening = () => !!props.current.listening;
  const plain = () => !!props.current.plain;
  const field = (): Field | null => {
    const el = input.current;
    if (!el) return null;
    const v = el.value;
    return { value: v, start: el.selectionStart ?? v.length, end: el.selectionEnd ?? v.length };
  };
  const held = () => [...presses.values()].some((p) => p.key.kind === 'shift');
  const capsFor = (f: Field | null) => page === 'letters' && (shift !== 'off' || held() || (!plain() && !autoOff && !!f && wantsCaps(f)));

  function measure() {
    const o = box.getBoundingClientRect();
    origin = { x: o.left, y: o.top, w: o.width };
    const read = (el: HTMLElement): Key => {
      const r = el.getBoundingClientRect();
      const ch = el.dataset.ch ?? el.dataset.slot ?? '';
      const kind = (el.dataset.ch !== undefined ? 'ch' : el.dataset.slot !== undefined ? 'slot' : el.dataset.k) as Kind;
      const l = r.left + (el.classList.contains('edge-l') ? EDGE : 0);
      const rr = r.right - (el.classList.contains('edge-r') ? EDGE : 0);
      return { el, kind, ch, letter: kind === 'ch' && /^[a-z]$/.test(ch), l: r.left, t: r.top, r: r.right, b: r.bottom, cx: (l + rr) / 2 };
    };
    keys = [...box.querySelectorAll<HTMLElement>('[data-ch], [data-k]')].map(read);
    slots = [...box.querySelectorAll<HTMLElement>('[data-slot]')].map(read);
    barBottom = slots.length ? Math.max(...slots.map((s) => s.b)) : -Infinity;
    measuredAt = performance.now();
    stale = false;
  }

  // How far a point is outside a box (negative inside: how deep in it is).
  const reach = (k: Key, x: number, y: number) => {
    const dx = Math.max(k.l - x, x - k.r);
    const dy = Math.max(k.t - y, y - k.b);
    return dx <= 0 && dy <= 0 ? Math.max(dx, dy) : Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  };

  function oddsFor(prefix: string) {
    if (odds.prefix !== prefix) odds = { prefix, map: words && lex ? words.nextLetterOdds(lex, prefix) : new Map() };
    return odds.map;
  }

  /** The key under a point: the box it's in, or the nearest one, so gaps and edges count. Near a boundary between two
   * letters, the likelier next letter wins a few extra pixels (35% of its odds times half its width). */
  function pick(x: number, y: number): Key | null {
    const nearest = (pool: Key[]) => {
      let best: Key | null = null;
      let near = Infinity;
      for (const k of pool) {
        const d = reach(k, x, y);
        if (d < near) {
          near = d;
          best = k;
        }
      }
      return { best, near };
    };
    // The bar's ruled line, unless the slot there is blank: then it's just room above the top row.
    const bar = y < barBottom - 6 ? nearest(slots) : null;
    const hit = bar?.best && store.get()[Number(bar.best.ch)] ? bar : nearest(keys);
    const near = hit.near;
    let best = hit.best;
    if (!best?.letter || near < -7 || !lex || plain()) return best;
    const f = field();
    const map = f ? oddsFor(currentWord(f).word.toLowerCase()) : null;
    if (!map?.size) return best;
    // Counted from both sides of a boundary, so a full width moves the boundary by 35% of the odds times half a key.
    const grow = (k: Key) => 0.35 * (map.get(k.ch) ?? 0) * (k.r - k.l);
    let score = near - grow(best);
    for (const k of keys) {
      if (!k.letter || k === best) continue;
      const d = reach(k, x, y);
      if (d > 8) continue;
      const s = d - grow(k);
      if (s < score) {
        score = s;
        best = k;
      }
    }
    return best;
  }

  function light(el: HTMLElement, on: boolean) {
    const n = (lit.get(el) ?? 0) + (on ? 1 : -1);
    if (n > 0) lit.set(el, n);
    else lit.delete(el);
    el.classList.toggle('pressed', n > 0);
  }

  function showPress(p: Press) {
    light(p.key.el, true);
    if (p.key.kind !== 'ch') return;
    const k = p.key;
    const label = k.letter && capsFor(field()) ? k.ch.toUpperCase() : k.ch;
    const x = Math.min(Math.max(k.cx - origin.x - BUBBLE_W / 2, 0), origin.w - BUBBLE_W);
    const y = k.t + KEY_TOP - origin.y - BUBBLE_H - 2;
    bubble.textContent = label;
    bubble.style.transform = `translate(${x}px, ${y}px)`;
    bubble.classList.add('show');
    bubbleFor = p.id;
  }

  function hidePress(p: Press) {
    light(p.key.el, false);
    if (bubbleFor === p.id) {
      bubble.classList.remove('show');
      bubbleFor = -1;
    }
  }

  function release(p: Press) {
    presses.delete(p.id);
    if (p.timer) clearTimeout(p.timer);
    p.timer = undefined;
    hidePress(p);
    if (p.caret) schedule();
  }

  /** Puts the edit in the field at once (value and caret), then tells React the same value. */
  function write(f: Field) {
    const el = input.current;
    if (!el) return;
    if (document.activeElement !== el) el.focus({ preventScroll: true });
    const changed = el.value !== f.value;
    // Through the element's own setter, so React still sees the change when told with an input event (phone-keyboard.tsx).
    if (changed) Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set?.call(el, f.value);
    el.setSelectionRange(f.start, f.end);
    written = f.value;
    autoSpace = null;
    if (changed) props.current.onText(f.value);
    follow = true;
    show(f);
    schedule();
  }

  /** Case, Shift, caret mode and the Add key, as attributes React never renders (so its renders can't undo them). */
  function show(f: Field | null) {
    const next = { caps: capsFor(f), lock: shift === 'lock', add: props.current.action !== 'add' || !!f?.value.trim(), caret: [...presses.values()].some((p) => p.caret) };
    if (next.caps !== shown.caps) box.toggleAttribute('data-caps', next.caps);
    if (next.lock !== shown.lock) box.toggleAttribute('data-lock', next.lock);
    if (next.caret !== shown.caret) box.toggleAttribute('data-caret', next.caret);
    const shiftKey = keys.find((k) => k.kind === 'shift')?.el;
    if (shiftKey && shiftKey.getAttribute('aria-pressed') !== String(next.caps)) shiftKey.setAttribute('aria-pressed', String(next.caps));
    const add = keys.find((k) => k.kind === 'add')?.el;
    if (add && add.getAttribute('aria-disabled') !== String(!next.add)) add.setAttribute('aria-disabled', String(!next.add));
    shown = next;
  }

  /** Suggestions follow the caret once per frame, however many keys land in it. */
  function schedule() {
    if (!frame) frame = requestAnimationFrame(refresh);
  }

  function refresh() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    const f = field();
    if (f && f.value !== written) {
      // Edited some other way (pasted, spoken, a hardware key): the added space no longer applies.
      autoSpace = null;
      written = f.value;
    }
    if (follow && input.current) showCaret(input.current);
    follow = false;
    show(f);
    store.set(f ? suggestions(f) : NO_SLOTS);
  }

  function suggestions(f: Field): Slots {
    if (!words || !lex || f.start !== f.end || listening() || plain()) return NO_SLOTS;
    const { word, from } = currentWord(f);
    const prev = prevWord(f.value, from);
    // A likely fix for a typo is only offered: tapping it is the one way it replaces the word.
    const fix = word ? words.autocorrect(lex, word, prev) : null;
    const list = [...(fix && fix !== word ? [fix] : []), ...words.suggest(lex, word, prev)].filter((w, i, all) => w && w !== word && all.indexOf(w) === i);
    const slot = (w: string | undefined): Slot | null => (w ? { label: w, word: w } : null);
    // The best guess goes in the middle, as on the iPhone.
    return [slot(list[1]), slot(list[0]), slot(list[2])];
  }

  function typeChar(ch: string) {
    const f = field();
    if (!f || listening()) return;
    if (MARKS.has(ch)) {
      const afterAuto = !!autoSpace && autoSpace.value === f.value && autoSpace.at === f.start && f.start === f.end;
      autoOff = false;
      write(punctuate(f, ch, afterAuto));
    } else {
      const upper = /^[a-z]$/.test(ch) && capsFor(f);
      if (/^[a-z]$/.test(ch)) {
        if (shift === 'once') shift = 'off';
        autoOff = false;
      }
      write(insert(f, upper ? ch.toUpperCase() : ch));
    }
    if (page !== 'letters') {
      symbolTyped = true;
      if (ch === "'") turnTo('letters');
    }
  }

  function typeSpace() {
    const f = field();
    if (!f || listening()) return;
    const spaced = insert(f, ' ');
    autoOff = false;
    write((!plain() && doubleSpacePeriod(spaced)) || spaced);
    if (page !== 'letters' && symbolTyped && !props.current.numbers) turnTo('letters');
  }

  function typeReturn() {
    const f = field();
    if (!f || listening()) return;
    autoOff = false;
    write(insert(f, '\n'));
  }

  /** One Delete step (a word at a time once held long enough); false when there was nothing to delete. */
  function deleteStep(byWord: boolean): boolean {
    const f = field();
    if (!f || listening()) return false;
    if (f.start === 0 && f.end === 0) return false;
    autoOff = false;
    write(byWord ? deleteWord(f) : backspace(f));
    return true;
  }

  function repeatDelete(p: Press) {
    const byWord = performance.now() - p.down >= WORDS_AFTER_MS || (p.steps ?? 0) >= WORDS_AFTER_STEPS;
    if (!presses.has(p.id) || !deleteStep(byWord)) return void (p.timer = undefined);
    p.steps = (p.steps ?? 0) + 1;
    p.timer = window.setTimeout(() => repeatDelete(p), byWord ? WORD_EVERY : REPEAT_EVERY);
  }

  function tapShift() {
    const now = performance.now();
    if (shift !== 'lock' && now - lastShiftTap < LOCK_TAP) {
      shift = 'lock';
      autoOff = false;
      lastShiftTap = -Infinity;
      return;
    }
    lastShiftTap = now;
    if (shift === 'lock' || capsFor(field())) {
      shift = 'off';
      autoOff = true;
    } else {
      shift = 'once';
    }
  }

  function turnTo(next: Page) {
    page = next;
    symbolTyped = false;
    setPage(next);
  }

  function pickSlot(s: Slot) {
    const f = field();
    if (!f || listening()) return;
    const { word, from } = currentWord(f);
    let w = s.word;
    // A prediction (nothing typed yet) at the start of a sentence starts with a capital.
    if (!word && capsFor(f)) w = shift === 'lock' ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1);
    if (shift === 'once') shift = 'off';
    autoOff = false;
    const next = replaceWord(f, from, w, true);
    write(next);
    autoSpace = { value: next.value, at: next.start };
  }

  function commit(p: Press) {
    switch (p.key.kind) {
      case 'ch': return typeChar(p.key.ch);
      case 'space': return p.caret ? undefined : typeSpace();
      case 'slot': return p.slot && pickSlot(p.slot);
      case 'mic': return props.current.onMic?.();
      case 'system': return props.current.onSystemKeyboard();
      case 'add': {
        const { action = 'add', onAction } = props.current;
        if (action === 'return') return typeReturn();
        const v = input.current?.value ?? '';
        return action === 'done' || v.trim() ? onAction?.(v) : undefined;
      }
      case 'shift': return show(field());
    }
  }

  /** Acts on a key at once: Shift, 123/abc and Delete work on touch down. */
  function down(p: Press) {
    switch (p.key.kind) {
      case 'shift': tapShift(); break;
      case 'mode': turnTo(page === 'letters' ? 'numbers' : 'letters'); break;
      case 'more': turnTo(page === 'more' ? 'numbers' : 'more'); break;
      case 'del':
        if (deleteStep(false)) {
          p.steps = 1;
          p.timer = window.setTimeout(() => repeatDelete(p), REPEAT_AFTER);
        }
        break;
    }
  }

  // A press that types: finished early when the next finger lands, so overlapping taps keep their order.
  const rolls = (p: Press) => p.key.kind === 'ch' || p.key.kind === 'slot' || (p.key.kind === 'space' && !p.caret);

  function onDown(e: PointerEvent) {
    e.preventDefault();
    const now = performance.now();
    lastPointer = now;
    let rolled = false;
    for (const p of [...presses.values()]) {
      if (!rolls(p)) continue;
      release(p);
      commit(p);
      rolled = true;
    }
    if (!rolled && !presses.size && (stale || moving > 0 || now - measuredAt > 1000)) measure();
    const key = pick(e.clientX, e.clientY);
    if (!key) return;
    if (listening() && key.kind !== 'mic' && key.kind !== 'add') return;
    const p: Press = { id: e.pointerId, key, x0: e.clientX, down: now };
    // Two Shift taps make caps lock only with nothing between them.
    if (key.kind !== 'shift') lastShiftTap = -Infinity;
    if (key.kind === 'slot') {
      const s = store.get()[Number(key.ch)];
      if (!s) return;
      p.slot = s;
    }
    try {
      box.setPointerCapture(e.pointerId);
    } catch {
      // Not an active pointer any more (it already lifted); up and cancel still clean up.
    }
    const old = presses.get(e.pointerId);
    if (old) release(old);
    down(p);
    presses.set(p.id, p);
    if (key.kind === 'add' && !shown.add) return;
    showPress(p);
    if (key.kind === 'shift' || key.kind === 'mode') show(field());
  }

  function onMove(e: PointerEvent) {
    const p = presses.get(e.pointerId);
    if (!p) return;
    const x = e.clientX;
    if (p.key.kind === 'space') {
      // Dragging along the space bar moves the caret instead of typing a space.
      if (!p.caret) {
        if (Math.abs(x - p.x0) <= CARET_START || listening()) return;
        p.caret = { anchor: x, steps: 0 };
        bubble.classList.remove('show');
        show(field());
      }
      const steps = Math.trunc((x - p.caret.anchor) / CARET_STEP);
      const f = steps !== p.caret.steps && field();
      if (f) {
        const n = moveCaret(f, steps - p.caret.steps);
        input.current!.setSelectionRange(n.start, n.end);
        follow = true;
        schedule();
      }
      p.caret.steps = steps;
      return;
    }
    if (p.key.kind !== 'ch') return;
    // Sliding onto another key before lifting picks that key instead (a few px inside it, so an edge doesn't flicker).
    const y = e.clientY;
    const k = keys.find((k) => k.kind === 'ch' && k !== p.key && x > k.l + 3 && x < k.r - 3 && y > k.t + 3 && y < k.b - 3);
    if (!k) return;
    hidePress(p);
    p.key = k;
    showPress(p);
  }

  function onUp(e: PointerEvent) {
    lastPointer = performance.now();
    const p = presses.get(e.pointerId);
    if (!p) return;
    release(p);
    commit(p);
  }

  function cancelAll() {
    for (const p of [...presses.values()]) release(p);
    show(field());
  }

  /** VoiceOver, Switch Control and hardware Enter press a key with a click and no touch of ours. */
  function onClick(e: MouseEvent) {
    if (performance.now() - lastPointer < CLICK_GUARD) return;
    const el = (e.target as Element).closest<HTMLElement>('[data-ch], [data-k], [data-slot]');
    if (!el) return;
    if (stale || !keys.length) measure();
    const key = [...keys, ...slots].find((k) => k.el === el);
    if (!key) return;
    if (listening() && key.kind !== 'mic' && key.kind !== 'add') return;
    const p: Press = { id: -2, key, x0: 0, down: performance.now() };
    if (key.kind === 'slot') {
      const s = store.get()[Number(key.ch)];
      if (!s) return;
      p.slot = s;
    }
    down(p);
    if (p.timer) clearTimeout(p.timer);
    commit(p);
    show(field());
  }

  const prevent = (e: Event) => e.preventDefault();
  const markStale = () => {
    stale = true;
  };
  // The keys, or a sheet around them, sliding in: they move without resizing, so every touch measures them again until
  // it settles (a tap mid-slide lands where the key is drawn at that moment).
  let moving = 0;
  const watched = new WeakSet<Animation>();
  const watch = (a: Animation) => {
    const t = (a.effect as KeyframeEffect | null)?.target;
    if (watched.has(a) || !t?.contains(box) || a.playState === 'finished') return;
    watched.add(a);
    moving++;
    stale = true;
    const end = () => {
      moving--;
      stale = true;
    };
    a.finished.then(end, end);
  };
  const onAnimate = (e: Event) => {
    if (e.target instanceof Element && e.target.contains(box)) e.target.getAnimations().forEach(watch);
  };
  const onVisibility = () => document.hidden && cancelAll();
  const onSelection = () => document.activeElement === input.current && !presses.size && schedule();
  const field0 = input.current;
  const opts = { passive: false } as const;
  box.addEventListener('pointerdown', onDown, opts);
  box.addEventListener('pointermove', onMove, opts);
  box.addEventListener('pointerup', onUp, opts);
  box.addEventListener('pointercancel', onUp, opts);
  // Keep the field focused and its caret put: no compatibility mouse events, no callout, no double-tap zoom.
  box.addEventListener('touchstart', prevent, opts);
  box.addEventListener('mousedown', prevent, opts);
  box.addEventListener('contextmenu', prevent, opts);
  box.addEventListener('click', onClick);
  document.addEventListener('selectionchange', onSelection);
  document.addEventListener('visibilitychange', onVisibility);
  document.addEventListener('animationstart', onAnimate);
  document.addEventListener('transitionrun', onAnimate);
  document.getAnimations?.().forEach(watch);
  field0?.addEventListener('input', schedule);
  window.addEventListener('resize', markStale);
  visualViewport?.addEventListener('resize', markStale);
  visualViewport?.addEventListener('scroll', markStale);
  const ro = new ResizeObserver(markStale);
  ro.observe(box);
  // The sheet slides up as it opens (fab-morph.ts); measure again once it has settled.
  const settle = () => !presses.size && measure();
  timers.push(window.setTimeout(settle, 0), window.setTimeout(settle, 800));
  measure();
  refresh();

  return {
    refresh,
    setWords(w: Words, l: Lexicon) {
      words = w;
      lex = l;
      odds = { prefix: '\0', map: new Map() };
      refresh();
    },
    relayout(next: Page) {
      page = next;
      if (next === 'letters') symbolTyped = false;
      measure();
      show(field());
    },
    destroy() {
      cancelAll();
      timers.forEach(clearTimeout);
      if (frame) cancelAnimationFrame(frame);
      ro.disconnect();
      box.removeEventListener('pointerdown', onDown);
      box.removeEventListener('pointermove', onMove);
      box.removeEventListener('pointerup', onUp);
      box.removeEventListener('pointercancel', onUp);
      box.removeEventListener('touchstart', prevent);
      box.removeEventListener('mousedown', prevent);
      box.removeEventListener('contextmenu', prevent);
      box.removeEventListener('click', onClick);
      document.removeEventListener('selectionchange', onSelection);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('animationstart', onAnimate);
      document.removeEventListener('transitionrun', onAnimate);
      field0?.removeEventListener('input', schedule);
      window.removeEventListener('resize', markStale);
      visualViewport?.removeEventListener('resize', markStale);
      visualViewport?.removeEventListener('scroll', markStale);
    },
  };
}
