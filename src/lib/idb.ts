// A few lines over IndexedDB: the saved copy of what the screens showed (cache.ts) and quick adds waiting for a
// connection (outbox.ts). Every call resolves, never throws: without IndexedDB (private mode, storage evicted or
// full) the app simply works from the network.
export type StoreName = 'entries' | 'outbox';

let db: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  db ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const req = indexedDB.open('penciled', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('entries', { keyPath: 'key' });
      req.result.createObjectStore('outbox', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  return db;
}

async function run<T>(store: StoreName, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest | void): Promise<T | undefined> {
  const d = await open();
  if (!d) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = d.transaction(store, mode);
      const req = work(tx.objectStore(store));
      tx.oncomplete = () => resolve(req?.result as T);
      tx.onerror = tx.onabort = () => (console.warn('IndexedDB', tx.error), resolve(undefined));
    } catch (e) {
      console.warn('IndexedDB', e);
      resolve(undefined);
    }
  });
}

export const idbAll = async <T>(store: StoreName) => (await run<T[]>(store, 'readonly', (s) => s.getAll())) ?? [];
export const idbFind = async <T>(store: StoreName, key: string): Promise<T | null | undefined> => {
  const found = await run<T[]>(store, 'readonly', (s) => s.getAll(key));
  return found && (found[0] ?? null);
};
export const idbPut = (store: StoreName, value: unknown) => run(store, 'readwrite', (s) => void s.put(value));
export const idbDelete = (store: StoreName, key: string) => run(store, 'readwrite', (s) => void s.delete(key));
export const idbClear = (store: StoreName) => run(store, 'readwrite', (s) => void s.clear());
