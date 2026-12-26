import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { openSystemKeyboard, SketchKeyboard, type TypingField } from '../components/sketch-keyboard/sketch-keyboard';
import { OWN_KEYS, useMediaQuery } from '../lib/use-media-query';
import { trackVisualViewport } from '../lib/visual-viewport';

/** Input types the notebook keyboard types into (they have a caret it can move); the rest keep the system's own
 * keyboard or picker: email and password (autofill), numbers, dates and times. */
const TEXT_TYPES = new Set(['text', 'search', 'url', 'tel']);
/** Room kept between the field and the keys (and the top of the screen). */
const MARGIN = 16;
const TOP = 72;

function typable(el: EventTarget | null): el is TypingField {
  const ok = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_TYPES.has(el.type));
  // data-keys="own": quick add, whose sheet has its own copy of the keyboard.
  return ok && !el.readOnly && !el.disabled && !el.closest('[data-keys="own"]');
}

/** The field a touch is about to focus: the field itself, or the one its label points at. */
function fieldFor(el: EventTarget | null): TypingField | null {
  if (typable(el)) return el;
  const control = el instanceof Element ? el.closest('label')?.control : null;
  return typable(control ?? null) ? (control as TypingField) : null;
}

/** inputmode="none" keeps the system keyboard away; the field's own inputmode is kept to put back and to read. */
function tag(el: TypingField) {
  if (el.dataset.keysMode !== undefined) return;
  el.dataset.keysMode = el.getAttribute('inputmode') ?? '';
  el.setAttribute('inputmode', 'none');
}

function untag(el: TypingField) {
  const mode = el.dataset.keysMode;
  if (mode) el.setAttribute('inputmode', mode);
  else el.removeAttribute('inputmode');
  delete el.dataset.keysMode;
}

function untagAll() {
  document.querySelectorAll<TypingField>('[data-keys-mode]').forEach(untag);
}

/** Scrolls the field (each scrolling box around it, then the page) so it sits above the keys at `limit`. */
function reveal(el: HTMLElement, limit: number) {
  const shift = (r: DOMRect, top: number, bottom: number) =>
    // Too tall to fit: its top goes first.
    r.bottom > bottom ? Math.min(r.bottom - bottom, r.top - top) : r.top < top ? r.top - top : 0;
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight || !/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
    const b = box.getBoundingClientRect();
    const d = shift(el.getBoundingClientRect(), b.top + MARGIN, Math.min(b.bottom, limit) - MARGIN);
    if (d) box.scrollTop += d;
  }
  const d = shift(el.getBoundingClientRect(), TOP, limit - MARGIN);
  if (d) window.scrollBy(0, d);
}

/**
 * Phone: every text field types on the notebook keyboard that quick add uses. It docks at the bottom while a field has
 * focus; the page gets that much room at its end, sheets sit right on top of it, and the field scrolls up above it
 * (again as it grows). Tapping something that isn't a field puts it away, as does done.
 */
export function PhoneKeyboard() {
  const on = useMediaQuery(OWN_KEYS);
  const [target, setTarget] = useState<{ el: TypingField; id: number } | null>(null);
  const [system, setSystem] = useState<TypingField | null>(null);
  const onSystem = useRef<TypingField | null>(null);
  const input = useRef<TypingField | null>(null);
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    input.current = target?.el ?? null;
  }, [target]);

  useEffect(() => {
    if (!on) return;
    let n = 0;
    let pressed: TypingField | null = null;
    const leaveSystem = () => {
      if (onSystem.current) tag(onSystem.current);
      onSystem.current = null;
      setSystem(null);
    };
    const focus = (el: TypingField) => {
      if (el === onSystem.current) return;
      leaveSystem();
      tag(el);
      setTarget((t) => (t?.el === el ? t : { el, id: ++n }));
    };
    // Tagged before the tap focuses it, so the system keyboard never starts to open.
    const onDown = (e: PointerEvent) => {
      pressed = fieldFor(e.target);
      if (pressed && pressed !== onSystem.current) tag(pressed);
    };
    const onFocusIn = (e: FocusEvent) => {
      if (typable(e.target)) focus(e.target);
    };
    const onFocusOut = () => setTimeout(() => {
      const el = document.activeElement;
      if (typable(el)) return;
      leaveSystem();
      setTarget(null);
    });
    // A tap on anything but a field or the keys (a button, the page) puts the keys away once its own click is done.
    const onClick = (e: MouseEvent) => {
      const el = document.activeElement;
      if (!typable(el) || el === pressed || fieldFor(e.target) || (e.target as Element).closest?.('.phone-keys, [data-keeps-keys]')) return;
      setTimeout(() => {
        if (document.activeElement === el) el.blur();
        else if (!el.isConnected && !typable(document.activeElement)) {
          leaveSystem();
          setTarget(null);
        }
      });
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('click', onClick, true);
    if (typable(document.activeElement)) focus(document.activeElement);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('click', onClick, true);
      leaveSystem();
      untagAll();
      setTarget(null);
    };
  }, [on]);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!system || !vv) return;
    const stopTracking = trackVisualViewport();
    const fit = () => reveal(system, vv.offsetTop + vv.height);
    vv.addEventListener('resize', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      stopTracking();
    };
  }, [system]);

  // While the keys are up: --keys-h and data-sketch-keys on <html> make room for them (styles.css), and the field
  // scrolls above them when it gets focus, when it grows and when the keys change height.
  const el = target?.el;
  useEffect(() => {
    const keys = host.current;
    if (!el || !keys) return;
    const root = document.documentElement;
    let frame = 0;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => reveal(el, window.innerHeight - keys.offsetHeight));
    };
    const size = () => {
      root.style.setProperty('--keys-h', `${keys.offsetHeight}px`);
      fit();
    };
    root.setAttribute('data-sketch-keys', '');
    size();
    const ro = new ResizeObserver(size);
    ro.observe(keys);
    el.addEventListener('input', fit);
    window.addEventListener('resize', fit);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      el.removeEventListener('input', fit);
      window.removeEventListener('resize', fit);
      root.removeAttribute('data-sketch-keys');
      root.style.removeProperty('--keys-h');
    };
  }, [el]);

  // React only learns of a change from an input event; the keyboard has already put the value (and caret) in the field.
  const typed = useCallback(() => input.current?.dispatchEvent(new Event('input', { bubbles: true })), []);
  const done = useCallback(() => input.current?.blur(), []);
  const toSystemKeyboard = useCallback(() => {
    const el = input.current;
    if (!el) return;
    onSystem.current = el;
    setSystem(el);
    setTarget(null);
    untag(el);
    openSystemKeyboard(el);
  }, []);

  if (!on || !el) return null;
  const mode = el.dataset.keysMode ?? '';
  const plain = el.type === 'url' || el.type === 'tel' || mode === 'url' || mode === 'email'
    || /^(none|off)$/.test(el.getAttribute('autocapitalize') ?? '') || el.getAttribute('autocorrect') === 'off' || el.getAttribute('spellcheck') === 'false';
  const numbers = el.type === 'tel' || /^(tel|numeric|decimal)$/.test(mode);
  return createPortal(
    <div className="phone-keys" ref={host}>
      <SketchKeyboard
        key={target.id}
        input={input}
        onText={typed}
        action={el instanceof HTMLTextAreaElement ? 'return' : 'done'}
        onAction={done}
        onSystemKeyboard={toSystemKeyboard}
        plain={plain}
        numbers={numbers}
      />
    </div>,
    document.body,
  );
}
