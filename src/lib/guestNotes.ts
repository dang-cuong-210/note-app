import type { Note, Folder } from '@/types';
import type { GuestSnapshot } from './guestStorage';

export function createGuestNote(snapshot: GuestSnapshot, folderId: string | null = null): GuestSnapshot {
  if (folderId !== null && !snapshot.folders.some(folder => folder.id === folderId)) {
    throw new Error('Guest folder not found');
  }
  const now = Date.now();
  const note: Note = {
    id: crypto.randomUUID(), title: '', content: '', folderId,
    pinned: false, archived: false, trashed: false, trashedAt: null,
    createdAt: now, updatedAt: now,
  };
  return { ...snapshot, notes: [note, ...snapshot.notes] };
}

export function updateGuestNote(snapshot: GuestSnapshot, id: string, patch: Partial<Pick<Note, 'title' | 'content' | 'pinned' | 'archived' | 'folderId'>>): GuestSnapshot {
  if (patch.folderId != null && !snapshot.folders.some(folder => folder.id === patch.folderId)) {
    throw new Error('Guest folder not found');
  }
  return { ...snapshot, notes: snapshot.notes.map(note =>
    note.id === id ? { ...note, ...patch, updatedAt: Date.now() } : note) };
}

export function trashGuestNote(snapshot: GuestSnapshot, id: string, trashed = true): GuestSnapshot {
  const now = Date.now();
  return { ...snapshot, notes: snapshot.notes.map(note =>
    note.id === id ? { ...note, trashed, trashedAt: trashed ? now : null, updatedAt: now } : note) };
}

export function deleteGuestNote(snapshot: GuestSnapshot, id: string): GuestSnapshot {
  return { ...snapshot, notes: snapshot.notes.filter(note => note.id !== id || !note.trashed) };
}

export function createGuestFolder(snapshot: GuestSnapshot, name: string, parentId: string | null = null): GuestSnapshot {
  if (!name.trim()) throw new Error('Folder name is required');
  if (parentId !== null && !snapshot.folders.some(folder => folder.id === parentId)) {
    throw new Error('Guest parent folder not found');
  }
  const folder: Folder = { id: crypto.randomUUID(), name: name.trim(), parentId, createdAt: Date.now() };
  return { ...snapshot, folders: [...snapshot.folders, folder] };
}
