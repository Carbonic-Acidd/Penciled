import { useEffect } from 'react';

/**
 * Keeps keyboard and screen-reader users in place. When the focused element disappears (a finished row, a replaced
 * button, a new page), focus goes to the open dialog, or else the page's heading, instead of falling to <body>. A
 * focused button that turns disabled while it works gets focus back when it's enabled again. The tab is named after
 * the page.
 */
export function usePageFocus() {
  useEffect(() => {
    let last: Element | null = null;
    let waiting: HTMLButtonElement | null = null; // disabled while focused
    let wantH1 = false; // focus went to <main> because the new page's heading wasn't rendered yet
    const main = () => document.getElementById('main');
    const onFocusIn = (e: FocusEvent) => {
      last = e.target as Element;
      waiting = null;
      if (last !== main()) wantH1 = false;
    };
    const onChange = (records: MutationRecord[]) => {
      const h1 = document.querySelector<HTMLElement>('main h1');
      const title = h1?.textContent?.trim();
      document.title = title ? `${title} – Penciled` : 'Penciled';
      const active = document.activeElement;
      for (const r of records) {
        if (r.type !== 'attributes' || r.target !== last || !(last instanceof HTMLButtonElement)) continue;
        if (last.disabled) waiting = last;
        else if (waiting === last && (active === document.body || active === last)) {
          waiting = null;
          last.focus({ preventScroll: true });
        }
      }
      if (wantH1 && h1 && active === main()) {
        wantH1 = false;
        h1.tabIndex = -1;
        h1.focus({ preventScroll: true });
        return;
      }
      if (active !== document.body || !last || last.isConnected) return;
      last = null;
      const dialog = [...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')].at(-1);
      const target = dialog ?? h1 ?? main();
      if (!target) return;
      if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
      target.focus({ preventScroll: true });
      wantH1 = !h1 && !dialog;
    };
    const observer = new MutationObserver(onChange);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled'] });
    document.addEventListener('focusin', onFocusIn);
    return () => {
      observer.disconnect();
      document.removeEventListener('focusin', onFocusIn);
    };
  }, []);
}
