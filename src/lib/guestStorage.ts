import type { Note, Folder, Settings, Attachment } from '@/types';

export interface GuestSnapshot {
  notes: Note[];
  folders: Folder[];
  settings?: Settings;
  attachments?: Attachment[];
}

const DB_NAME = 'tanooki-guest-v1';
const STORE = 'workspace';
const KEY = 'snapshot';

function openGuestDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE);
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

export async function loadGuestSnapshot(): Promise<GuestSnapshot> {
  const db = await openGuestDatabase();
  try {
    return await new Promise<GuestSnapshot>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve(request.result ?? { notes: [], folders: [] });
      request.onerror = () => reject(request.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function mutateGuestSnapshot(
  update: (snapshot: GuestSnapshot) => GuestSnapshot,
): Promise<GuestSnapshot> {
  const db = await openGuestDatabase();
  try {
    return await new Promise<GuestSnapshot>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const request = store.get(KEY);
      let next: GuestSnapshot;
      tx.oncomplete = () => resolve(next);
      tx.onabort = () => reject(tx.error ?? new Error('Guest storage transaction aborted'));
      request.onsuccess = () => {
        try {
          next = update(request.result ?? { notes: [], folders: [] });
          store.put(next, KEY);
        } catch (error) {
          reject(error);
          tx.abort();
        }
      };
    });
  } finally {
    db.close();
  }
}

export async function saveGuestSnapshot(snapshot: GuestSnapshot): Promise<void> {
  await mutateGuestSnapshot(() => snapshot);
}
