import type { CanvasStatus, connectCanvas } from '../../lib/canvas';

export type ConnectState =
  | { step: 'loading' }
  | { step: 'ready' }
  | { step: 'offer'; error: string }
  | { step: 'connecting' }
  | { step: 'connected'; note: string; unmatched: number; synced: boolean };

export function afterStatus(prev: ConnectState, status: CanvasStatus | null): ConnectState {
  if (prev.step === 'connecting' || prev.step === 'connected') return prev;
  if (!status) return prev.step === 'loading' ? { step: 'ready' } : prev;
  if (status.connected || status.usingFixtures) return { step: 'ready' };
  return prev.step === 'offer' ? prev : { step: 'offer', error: '' };
}

export const needClass = (n: number) => (n ? `${n} course${n === 1 ? ' needs' : 's need'} a class.` : '');

export function afterConnect(result: Awaited<ReturnType<typeof connectCanvas>>): ConnectState {
  if ('syncError' in result) return { step: 'connected', note: `Canvas connected, but the first sync failed: ${result.syncError}`, unmatched: 0, synced: false };
  const { sync } = result;
  if (!sync.connected) return { step: 'ready' };
  const nothing = sync.unmatchedCourses ? 'Canvas connected.' : 'Canvas connected. Nothing to review yet.';
  return { step: 'connected', note: sync.newItems + sync.changedItems ? '' : nothing, unmatched: sync.unmatchedCourses, synced: true };
}
