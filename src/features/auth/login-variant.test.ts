import { describe, expect, it } from 'vitest';
import { DEFAULT_LOGIN_VARIANT, pickLoginVariant } from './login-variant';

describe('pickLoginVariant', () => {
  it('uses the default with nothing asked or remembered', () => {
    expect(pickLoginVariant('', null)).toEqual({ variant: DEFAULT_LOGIN_VARIANT });
    expect(DEFAULT_LOGIN_VARIANT).toBe('tabs');
  });

  it('takes ?login= and asks to remember it', () => {
    expect(pickLoginVariant('?login=split', null)).toEqual({ variant: 'split', store: 'split' });
    expect(pickLoginVariant('?view=month&login=notebook', 'split')).toEqual({ variant: 'notebook', store: 'notebook' });
    expect(pickLoginVariant('?login=classic', null)).toEqual({ variant: 'classic', store: 'classic' });
  });

  it('falls back to the remembered choice without ?login=', () => {
    expect(pickLoginVariant('?view=week', 'notebook')).toEqual({ variant: 'notebook' });
  });

  it('forgets on an empty or unknown ?login=, and ignores a stale stored value', () => {
    expect(pickLoginVariant('?login=', 'split')).toEqual({ variant: DEFAULT_LOGIN_VARIANT, store: null });
    expect(pickLoginVariant('?login=fancy', 'split')).toEqual({ variant: DEFAULT_LOGIN_VARIANT, store: null });
    expect(pickLoginVariant('', 'removed-variant')).toEqual({ variant: DEFAULT_LOGIN_VARIANT });
  });
});
