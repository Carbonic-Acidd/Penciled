import { beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ signInWithPassword: vi.fn(), signUp: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { auth } }));

const { enter, problemBefore, problemFrom } = await import('./sign-in');

const WRONG = { code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' };
const TAKEN = { code: 'user_already_exists', status: 422, message: 'User already registered' };

beforeEach(() => {
  auth.signInWithPassword.mockReset();
  auth.signUp.mockReset();
});

describe('problems found before asking the server', () => {
  it('names the first field to fix', () => {
    expect(problemBefore('in', '', true, '')?.at).toBe('email');
    expect(problemBefore('in', 'sam@', false, 'secret')?.at).toBe('email');
    expect(problemBefore('in', 'sam@school.edu', true, '')?.at).toBe('password');
    expect(problemBefore('in', 'sam@school.edu', true, 'secret')).toBeNull();
  });
  it('stops a password longer than the server takes before it gets there', () => {
    expect(problemBefore('up', 'sam@school.edu', true, 'a'.repeat(72))).toBeNull();
    expect(problemBefore('up', 'sam@school.edu', true, 'a'.repeat(73))?.at).toBe('password');
    expect(problemBefore('in', 'sam@school.edu', true, 'a'.repeat(73))).toBeNull();
  });
  it('asks for a longer password only when making an account', () => {
    expect(problemBefore('up', 'sam@school.edu', true, 'short')?.text).toBe('Use at least 6 characters.');
    expect(problemBefore('in', 'sam@school.edu', true, 'short')).toBeNull();
  });
});

describe('problems from the server', () => {
  it('says what to do in plain words', () => {
    expect(problemFrom(WRONG, true)).toEqual({ at: 'password', text: 'That email and password don’t match.' });
    expect(problemFrom({ code: 'over_request_rate_limit', status: 429, message: 'x' }, true).text).toMatch(/Wait a minute/);
  });
  it('blames the connection, not the password, when nothing answered', () => {
    expect(problemFrom({ status: 0, message: 'Failed to fetch' }, false).text).toMatch(/offline/);
    expect(problemFrom({ status: 0, message: 'Failed to fetch' }, true).text).toMatch(/Couldn’t reach/);
    expect(problemFrom({ status: 503, message: '{}' }, true).text).toMatch(/Couldn’t reach/);
  });
  it('keeps the server’s own words for anything else', () => {
    expect(problemFrom({ code: 'user_banned', status: 403, message: 'User is banned' }, true)).toEqual({ at: 'form', text: 'User is banned' });
  });
});

describe('making an account that already exists', () => {
  it('signs in when the password is right', async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: TAKEN });
    auth.signInWithPassword.mockResolvedValue({ data: {}, error: null });
    expect(await enter('up', 'sam@school.edu', 'secret1')).toEqual({ signedIn: true });
  });
  it('turns to signing in when the password is wrong', async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: TAKEN });
    auth.signInWithPassword.mockResolvedValue({ data: {}, error: WRONG });
    expect(await enter('up', 'sam@school.edu', 'secret1')).toMatchObject({ problem: { at: 'password', mode: 'in' } });
  });
});

describe('a new account', () => {
  it('waits for the email link when the server wants one', async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: null });
    expect(await enter('up', 'sam@school.edu', 'secret1')).toMatchObject({ notice: expect.stringContaining('Check your email') });
    expect(auth.signInWithPassword).not.toHaveBeenCalled();
  });
});
