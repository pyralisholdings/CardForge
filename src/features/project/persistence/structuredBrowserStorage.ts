import { BROWSER_STORAGE_OBJECT_STORE, openBrowserStorageDatabase } from './indexedDbStorage';

const runStructuredRequest = async <T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> => {
  const database = await openBrowserStorageDatabase();
  return await new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(BROWSER_STORAGE_OBJECT_STORE, mode);
    const request = action(transaction.objectStore(BROWSER_STORAGE_OBJECT_STORE));
    request.onerror = () => reject(request.error ?? new Error('Browser storage request failed.'));
    transaction.oncomplete = () => {
      database.close();
      resolve(request.result);
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error ?? new Error('Browser storage transaction failed.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error ?? new Error('Browser storage transaction was aborted.'));
    };
  });
};

export const readStructuredBrowserValue = async <T>(key: string): Promise<T | null> => {
  if (typeof indexedDB === 'undefined') return null;
  const value = await runStructuredRequest<T | undefined>('readonly', (store) => store.get(key));
  return value ?? null;
};

export const writeStructuredBrowserValue = async <T>(key: string, value: T): Promise<void> => {
  await runStructuredRequest('readwrite', (store) => store.put(value, key));
};

/** Update one structured record atomically, including records containing handles. */
export const updateStructuredBrowserValue = async <T>(key: string, update: (current: T | null) => T): Promise<void> => {
  const database = await openBrowserStorageDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(BROWSER_STORAGE_OBJECT_STORE, 'readwrite');
      const store = transaction.objectStore(BROWSER_STORAGE_OBJECT_STORE);
      const request = store.get(key);
      request.onsuccess = () => {
        try { store.put(update((request.result as T | undefined) ?? null), key); }
        catch (error) { transaction.abort(); reject(error); }
      };
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Unable to update browser storage.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Browser storage update was aborted.'));
    });
  } finally { database.close(); }
};

/** Commit related connection changes together; never leave half a disconnect. */
export const writeStructuredBrowserChanges = async (changes: ReadonlyArray<{ key: string; value?: unknown; remove?: boolean }>, assertCurrent: () => void): Promise<void> => {
  const database = await openBrowserStorageDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(BROWSER_STORAGE_OBJECT_STORE, 'readwrite');
      const store = transaction.objectStore(BROWSER_STORAGE_OBJECT_STORE);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Unable to update browser storage.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Browser storage update was aborted.'));
      try {
        assertCurrent();
        for (const change of changes) {
          if (change.remove) store.delete(change.key);
          else store.put(change.value, change.key);
        }
      } catch (error) { transaction.abort(); reject(error); }
    });
  } finally { database.close(); }
};

/** One native transaction for the artwork externalized from one workspace save. */
export const writeStructuredBrowserValues = async (values: ReadonlyMap<string, Blob>): Promise<void> => {
  if (!values.size) return;
  const database = await openBrowserStorageDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(BROWSER_STORAGE_OBJECT_STORE, 'readwrite');
      const store = transaction.objectStore(BROWSER_STORAGE_OBJECT_STORE);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Unable to save project artwork.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Project artwork transaction was aborted.'));
      try { for (const [key, value] of values) store.put(value, key); }
      catch (error) { transaction.abort(); reject(error); }
    });
  } finally { database.close(); }
};

export const removeStructuredBrowserValue = async (key: string): Promise<void> => {
  if (typeof indexedDB === 'undefined') return;
  await runStructuredRequest('readwrite', (store) => store.delete(key));
};
