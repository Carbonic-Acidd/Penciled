import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

function deviceWhoseConnectionDies(deadConnections: number) {
  const written: unknown[] = [];
  let opens = 0;
  const connection = (isDead: boolean) => ({
    transaction: () => {
      if (isDead) throw new DOMException('The database connection is closing.', 'InvalidStateError');
      const tx = { objectStore: () => ({ put: (value: unknown) => (written.push(value), { result: 'key' }) }), oncomplete: () => {} };
      queueMicrotask(() => tx.oncomplete());
      return tx;
    },
  });
  vi.stubGlobal('indexedDB', {
    open: () => {
      const request = { result: connection(++opens <= deadConnections), onsuccess: () => {} };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  });
  return { written, opens: () => opens };
}

it('opens the device storage again when iOS has closed it, and still writes', async () => {
  const device = deviceWhoseConnectionDies(1);
  const { idbPut } = await import('./idb');
  expect(await idbPut('marks', { id: 'essay' })).toBe('key');
  expect(device.written).toEqual([{ id: 'essay' }]);
});

it('gives up after one more try', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const device = deviceWhoseConnectionDies(9);
  const { idbPut } = await import('./idb');
  expect(await idbPut('marks', { id: 'essay' })).toBeUndefined();
  expect(device.opens()).toBe(2);
});
