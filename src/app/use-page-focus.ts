import { useEffect } from 'react';

/**
 * Keeps keyboard and screen-reader users in place. When the focused element disappears (a finished row, a replaced
 * button, a new page), focus goes to the page's heading instead of falling to <body>. The tab is named after the page.
 */
export function usePageFocus() {
  useEffect(() => {
    let last: Element | null = null;
    const onFocusIn = (e: FocusEvent) => (last = e.target as Element);
    const onChange = () => {
      const h1 = document.querySelector<HTMLElement>('main h1');
      const title = h1?.textContent?.trim();
      document.title = title ? `${title} – Penciled` : 'Penciled';
      if (document.activeElement !== document.body || !last || last.isConnected) return;
      last = null;
      const target = h1 ?? document.getElementById('main');
      if (!target) return;
      if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
      target.focus({ preventScroll: true });
    };
    const observer = new MutationObserver(onChange);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    document.addEventListener('focusin', onFocusIn);
    return () => {
      observer.disconnect();
      document.removeEventListener('focusin', onFocusIn);
    };
  }, []);
}
