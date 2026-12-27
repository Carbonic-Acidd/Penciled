import { describe, expect, it } from 'vitest';
import { afterConnect, afterStatus, needClass, type ConnectState } from './connect-state';

const status = { connected: false, usingFixtures: false, hint: null };
const loading: ConnectState = { step: 'loading' };
const offer: ConnectState = { step: 'offer', error: 'Bad link' };
const synced = { connected: true as const, newItems: 0, changedItems: 0, unmatchedCourses: 0 };

describe('the empty Inbox and Canvas', () => {
  it('offers to connect only when Canvas is known not to be connected', () => {
    expect(afterStatus(loading, status)).toEqual({ step: 'offer', error: '' });
    expect(afterStatus(loading, { ...status, connected: true })).toEqual({ step: 'ready' });
    expect(afterStatus(loading, { ...status, usingFixtures: true })).toEqual({ step: 'ready' });
    expect(afterStatus(loading, null)).toEqual({ step: 'ready' });
  });

  it('keeps what it knows when a later check fails or lands mid-connect', () => {
    expect(afterStatus(offer, null)).toBe(offer);
    expect(afterStatus(offer, status)).toBe(offer);
    expect(afterStatus({ step: 'connecting' }, status)).toEqual({ step: 'connecting' });
  });

  it('still offers to connect when the answer comes after it stopped waiting', () => {
    expect(afterStatus(afterStatus(loading, null), status)).toEqual({ step: 'offer', error: '' });
  });

  it('says what the first sync did', () => {
    expect(afterConnect({ sync: synced })).toMatchObject({ note: 'Canvas connected. Nothing to review yet.', synced: true });
    expect(afterConnect({ sync: { ...synced, newItems: 2 } })).toMatchObject({ note: '', unmatched: 0 });
    expect(afterConnect({ sync: { ...synced, unmatchedCourses: 3 } })).toMatchObject({ note: 'Canvas connected.', unmatched: 3 });
    expect(afterConnect({ syncError: 'Canvas feed returned 503' })).toMatchObject({ note: 'Canvas connected, but the first sync failed: Canvas feed returned 503', synced: false });
    expect([needClass(0), needClass(1), needClass(2)]).toEqual(['', '1 course needs a class.', '2 courses need a class.']);
  });
});
