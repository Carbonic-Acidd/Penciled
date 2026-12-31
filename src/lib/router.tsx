import { useEffect, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

// Minimal pathname router: usePath() + navigate() + <Link>. Vercel rewrites every non-/api path to index.html.
function subscribe(callback: () => void) {
  window.addEventListener('popstate', callback);
  return () => window.removeEventListener('popstate', callback);
}

// A form with unsaved changes asks before in-app navigation, Cancel, reload or closing the tab drops them.
let leaveGuard: (() => boolean) | null = null;

/** True when it's fine to leave the current page (asking first if a form has unsaved changes). */
export function canLeave(): boolean {
  if (leaveGuard && !leaveGuard()) return false;
  leaveGuard = null;
  return true;
}

/** True while a form has unsaved changes (without asking). */
export function hasUnsavedChanges(): boolean {
  return leaveGuard !== null;
}

/** After a save or delete: the changes are no longer unsaved. */
export function allowLeave() {
  leaveGuard = null;
}

export function useLeaveGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const ask = () => confirm('Leave without saving? Your changes will be lost.');
    leaveGuard = ask;
    const onUnload = (e: BeforeUnloadEvent) => {
      if (leaveGuard === ask) e.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      if (leaveGuard === ask) leaveGuard = null;
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [dirty]);
}

const at = () => location.pathname + location.search;
let here = at();
window.addEventListener('popstate', () => {
  if (at() === here || canLeave()) here = at();
  else history.pushState({ fromApp: true }, '', here);
});

export function navigate(to: string, replace = false) {
  if (to !== at() && !canLeave()) return;
  if (replace) history.replaceState(history.state, '', to);
  else history.pushState({ fromApp: true }, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function goBack() {
  if (history.state?.fromApp) history.back();
  else navigate('/', true);
}

export function usePath(): string {
  return useSyncExternalStore(subscribe, () => location.pathname);
}

export function useSearchParams(): URLSearchParams {
  return new URLSearchParams(useSyncExternalStore(subscribe, () => location.search));
}

/** matchPath('/classes/:id', '/classes/42') → { id: '42' }; null when it doesn't match. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/');
  const s = path.split('/');
  if (p.length !== s.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) params[p[i].slice(1)] = decodeURIComponent(s[i]);
    else if (p[i] !== s[i]) return null;
  }
  return params;
}

export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  // A caller's onClick runs first and may preventDefault; it never replaces the in-app navigation.
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(to);
  };
  return <a href={to} {...rest} onClick={click} />;
}
