// A few lines over IndexedDB: the saved copy of what the screens showed (cache.ts) and quick adds waiting for a
// connection (outbox.ts). Every call resolves, never throws: without IndexedDB (private mode, storage evicted or
// full) the app simply works from the network.
const DATABASES = {
  penciled: { entries: 'key', outbox: 'id' },
  'penciled-marks': { marks: 'id' },
} as const;
type DatabaseName = keyof typeof DATABASES;
export type StoreName = 'entries' | 'outbox' | 'marks';
const DATABASE_OF: Record<StoreName, DatabaseName> = { entries: 'penciled', outbox: 'penciled', marks: 'penciled-marks' };

const opened = new Map<DatabaseName, Promise<IDBDatabase | null>>();

function open(name: DatabaseName): Promise<IDBDatabase | null> {
  const already = opened.get(name);
  if (already) return already;
  const opening = new Promise<IDBDatabase | null>((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      for (const [store, keyPath] of Object.entries(DATABASES[name])) req.result.createObjectStore(store, { keyPath });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
  opened.set(name, opening);
  return opening;
}

async function run<T>(store: StoreName, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest | void, canReopen = true): Promise<T | undefined> {
  const name = DATABASE_OF[store];
  const d = await open(name);
  if (!d) return undefined;
  return new Promise((resolve) => {
    try {
      const tx = d.transaction(store, mode);
      const req = work(tx.objectStore(store));
      tx.oncomplete = () => resolve(req?.result as T);
      tx.onerror = tx.onabort = () => (console.warn('IndexedDB', tx.error), resolve(undefined));
    } catch (e) {
      opened.delete(name);
      if (canReopen) return resolve(run<T>(store, mode, work, false));
      console.warn('IndexedDB', e);
      resolve(undefined);
    }
  });
}

export const idbRead = <T>(store: StoreName) => run<T[]>(store, 'readonly', (s) => s.getAll());
export const idbAll = async <T>(store: StoreName) => (await idbRead<T>(store)) ?? [];
export const idbPut = (store: StoreName, value: unknown) => run<IDBValidKey>(store, 'readwrite', (s) => s.put(value));
export const idbDeleteIf = (store: StoreName, key: string, test: (value: unknown) => boolean) => run(store, 'readwrite', (s) => {
  const found = s.get(key);
  found.onsuccess = () => void (test(found.result) && s.delete(key));
});
export const idbDelete = (store: StoreName, key: string) => run(store, 'readwrite', (s) => void s.delete(key));
export const idbClear = (store: StoreName) => run(store, 'readwrite', (s) => void s.clear());
