/**
 * Which sign-in screen to draw (a design trial; see previews/ on the PR that added it):
 *   tabs      Sign in | New account tabs on top of the card, so a new student sees the way in first
 *   split     on a laptop, the logo and what Penciled does on the left, the form on the right; on a phone, the three
 *             points sit under the form
 *   notebook  the form on a page with a pink margin line, fields written on the lines, a heading per mode
 *   classic   the screen as it was: one card, "New here? Create an account" under it
 * Change DEFAULT to switch for everyone; `?login=split` (or tabs / notebook / classic) in the URL tries one on this
 * device until another is picked, `?login=` clears it.
 */
export const LOGIN_VARIANTS = ['tabs', 'split', 'notebook', 'classic'] as const;
export type LoginVariant = (typeof LOGIN_VARIANTS)[number];
export const DEFAULT_LOGIN_VARIANT: LoginVariant = 'tabs';
const KEY = 'penciled-login-variant';

const isVariant = (v: string | null): v is LoginVariant => LOGIN_VARIANTS.includes(v as LoginVariant);

/** The variant for a URL query and the device's remembered choice; `store` is what to remember (null: forget). */
export function pickLoginVariant(search: string, stored: string | null): { variant: LoginVariant; store?: string | null } {
  const asked = new URLSearchParams(search).get('login');
  if (asked !== null) return { variant: isVariant(asked) ? asked : DEFAULT_LOGIN_VARIANT, store: isVariant(asked) ? asked : null };
  return { variant: isVariant(stored) ? stored : DEFAULT_LOGIN_VARIANT };
}

/** The variant for this page load, remembering a `?login=` choice on the device (storage can be missing or blocked). */
export function loginVariant(): LoginVariant {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(KEY);
  } catch { /* private mode: the default */ }
  const { variant, store } = pickLoginVariant(location.search, stored);
  if (store !== undefined) {
    try {
      if (store) localStorage.setItem(KEY, store);
      else localStorage.removeItem(KEY);
    } catch { /* not remembered */ }
  }
  return variant;
}
