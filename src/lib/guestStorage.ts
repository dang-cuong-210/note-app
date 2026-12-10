import type { Note, Folder } from '@/types';

export interface GuestSnapshot {
  notes: Note[];
  folders: Folder[];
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

export async function saveGuestSnapshot(snapshot: GuestSnapshot): Promise<void> {
  const db = await openGuestDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
      tx.objectStore(STORE).put(snapshot, KEY);
    });
  } finally {
    db.close();
  }
}
