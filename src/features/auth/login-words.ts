export type Mode = 'in' | 'up';
export const SUBMIT: Record<Mode, string> = { in: 'Sign in', up: 'Create account' };
export const BUSY: Record<Mode, string> = { in: 'Signing in…', up: 'Creating account…' };
export const ASK: Record<Mode, string> = { in: 'New here?', up: 'Have an account?' };
export const OTHER: Record<Mode, string> = { in: 'Create an account', up: 'Sign in' };
