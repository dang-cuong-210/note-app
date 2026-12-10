import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_SETTINGS, type Attachment, type Note, type Settings } from '@/types';
import { rewriteDuplicatedContent } from '@/lib/noteMediaDuplication.js';
import { GUEST_FILE_LIMIT, readLocalFile } from '@/lib/readLocalFile';
import { createGuestFolder, createGuestNote, deleteGuestNote, trashGuestNote, updateGuestNote } from '@/lib/guestNotes';
import { loadGuestSnapshot, mutateGuestSnapshot, type GuestSnapshot } from '@/lib/guestStorage';
import { removeFolderAndPromoteChildren } from '@/lib/folderHierarchy.js';
import { mergeJsonBackupData, type JsonBackup } from '@/lib/jsonBackup.js';
import { isExpiredTrashedNote } from '@/lib/trashRetention.js';
import { isMeaningfulNoteContent } from '@/lib/editorBehavior.js';
import { applyFontSize, applyTheme } from '@/lib/utils';

type Change = (snapshot: GuestSnapshot) => GuestSnapshot;
const empty: GuestSnapshot = { notes: [], folders: [] };
const noAttachments: Attachment[] = [];

function keepAttachments(snapshot: GuestSnapshot, notes: Note[]): Attachment[] {
  const ids = new Set(notes.map(note => note.id));
  return (snapshot.attachments ?? noAttachments).filter(attachment => ids.has(attachment.noteId));
}

export function useGuestData(enabled: boolean) {
  const [snapshot, setSnapshot] = useState(empty);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<'load' | 'save' | null>(null);
  const current = useRef(empty);
  const pending = useRef<Change[]>([]);
  const saving = useRef<Promise<GuestSnapshot> | null>(null);

  const publish = useCallback((next: GuestSnapshot) => {
    current.current = next;
    setSnapshot(next);
  }, []);

  const load = useCallback(async () => {
    try {
      const next = await loadGuestSnapshot();
      const now = Date.now();
      if (next.notes.some(note => isExpiredTrashedNote(note, now))) {
        publish(await mutateGuestSnapshot(value => {
          const notes = value.notes.filter(note => !isExpiredTrashedNote(note, now));
          return { ...value, notes, attachments: keepAttachments(value, notes) };
        }));
      } else {
        publish(next);
      }
      setError(null);
      setLoaded(true);
    } catch {
      setError('load');
    }
  }, [publish]);

  useEffect(() => {
    if (enabled) void load();
  }, [enabled, load]);

  const settings = snapshot.settings ?? DEFAULT_SETTINGS;
  useEffect(() => {
    if (!enabled || !loaded) return;
    const apply = () => applyTheme(settings.theme);
    apply();
    applyFontSize(settings.fontSize);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [enabled, loaded, settings.theme, settings.fontSize]);

  const drain = useCallback(() => {
    if (saving.current) return saving.current;
    const work = async () => {
      let latest = current.current;
      try {
        while (pending.current.length) {
          const changes = pending.current.slice();
          latest = await mutateGuestSnapshot(value => changes.reduce((state, change) => change(state), value));
          pending.current.splice(0, changes.length);
        }
        publish(latest);
        setError(null);
        return latest;
      } catch (cause) {
        setError('save');
        throw cause;
      } finally {
        saving.current = null;
      }
    };
    if (!pending.current.length) return Promise.resolve(current.current);
    saving.current = work();
    return saving.current;
  }, [publish]);

  const commit = useCallback((change: Change) => {
    publish(change(current.current));
    pending.current.push(change);
    return drain();
  }, [drain, publish]);

  const edit = useCallback((change: Change) => {
    void commit(change).catch(() => { /* The workspace displays a retry action. */ });
  }, [commit]);

  const addNote = useCallback((folderId: string | null = null) => {
    const [note] = createGuestNote(current.current, folderId).notes;
    edit(value => ({ ...value, notes: [
      { ...note, folderId: value.folders.some(folder => folder.id === folderId) ? folderId : null },
      ...value.notes,
    ] }));
    return note;
  }, [edit]);

  const updateNoteContent = useCallback((id: string, title: string, content: string) =>
    edit(value => updateGuestNote(value, id, { title, content })), [edit]);

  const attachments = snapshot.attachments ?? noAttachments;
  return {
    attachments,
    getAttachmentsForNote: (noteId: string) => attachments.filter(attachment => attachment.noteId === noteId),
    notes: snapshot.notes,
    folders: snapshot.folders,
    settings,
    loaded,
    error,
    retry: () => error === 'load' ? load() : drain().catch(() => {}),
    flushAll: async () => { await drain(); },
    addNote,
    updateNoteContent,
    duplicateNote: async (id: string) => {
      const original = current.current.notes.find(note => note.id === id);
      if (!original) return null;
      const now = Date.now();
      const copyId = crypto.randomUUID();
      const idMap = new Map<string, string>();
      const copies = (current.current.attachments ?? noAttachments).filter(file => file.noteId === id).map(file => {
        const id = crypto.randomUUID();
        idMap.set(file.id, id);
        return { ...file, id, noteId: copyId, storagePath: id };
      });
      const copy = {
        ...original, id: copyId, title: original.title + ' (copy)',
        content: rewriteDuplicatedContent(original.content, new Map(), idMap),
        pinned: false, trashed: false, trashedAt: null, createdAt: now, updatedAt: now,
      };
      await commit(value => ({ ...value, notes: [
        { ...copy, folderId: value.folders.some(folder => folder.id === copy.folderId) ? copy.folderId : null },
        ...value.notes,
      ], attachments: [...(value.attachments ?? noAttachments), ...copies] }));
      return copy;
    },
    trashNote: (id: string) => edit(value => trashGuestNote(value, id)),
    restoreNote: (id: string) => edit(value => trashGuestNote(value, id, false)),
    permanentDelete: async (id: string) => {
      await commit(value => {
        const next = deleteGuestNote(value, id);
        return { ...next, attachments: keepAttachments(value, next.notes) };
      });
    },
    discardEmptyNoteDraft: async (id: string) => {
      const saved = await commit(value => {
        const hasFiles = value.attachments?.some(file => file.noteId === id);
        const notes = value.notes.filter(note =>
          note.id !== id || note.trashed || isMeaningfulNoteContent(note.title, note.content, hasFiles));
        return { ...value, notes };
      });
      return !saved.notes.some(note => note.id === id);
    },
    togglePin: (id: string) => edit(value => {
      const note = value.notes.find(item => item.id === id);
      return note ? updateGuestNote(value, id, { pinned: !note.pinned }) : value;
    }),
    archiveNote: (id: string, archived: boolean) => edit(value => updateGuestNote(value, id, { archived })),
    moveNote: (id: string, folderId: string | null) => edit(value => {
      if (folderId && !value.folders.some(folder => folder.id === folderId)) return value;
      return updateGuestNote(value, id, { folderId });
    }),
    addFolder: (name: string, parentId: string | null = null) => {
      const { folders } = createGuestFolder(current.current, name.trim() || 'New Folder', parentId);
      const folder = folders[folders.length - 1];
      edit(value => ({ ...value, folders: [...value.folders, {
        ...folder, parentId: value.folders.some(item => item.id === parentId) ? parentId : null,
      }] }));
      return folder;
    },
    renameFolder: (id: string, name: string) => edit(value => ({
      ...value, folders: value.folders.map(folder => folder.id === id ? { ...folder, name: name.trim() || folder.name } : folder),
    })),
    removeFolder: (id: string) => edit(value => ({
      ...value, folders: removeFolderAndPromoteChildren(value.folders, id).folders,
      notes: value.notes.map(note => note.folderId === id ? { ...note, folderId: null } : note),
    })),
    updateSettings: (updates: Partial<Settings>) => edit(value => ({
      ...value, settings: { ...DEFAULT_SETTINGS, ...value.settings, ...updates },
    })),
    importData: async (data: JsonBackup) => {
      let result = mergeJsonBackupData(data, current.current.notes, current.current.folders);
      await commit(value => {
        result = mergeJsonBackupData(data, value.notes, value.folders);
        return { ...value, notes: result.notes, folders: result.folders, settings: { ...DEFAULT_SETTINGS, ...value.settings, ...data.settings } };
      });
      const { notesAdded, notesUpdated, foldersAdded, foldersUpdated } = result;
      return { notesAdded, notesUpdated, foldersAdded, foldersUpdated, failed: 0 };
    },
    addAttachment: async (noteId: string, file: File) => {
      if (file.size > GUEST_FILE_LIMIT) return null;
      const id = crypto.randomUUID();
      const attachment: Attachment = {
        id, noteId, name: file.name, type: file.type, size: file.size,
        storagePath: id, url: await readLocalFile(file), createdAt: Date.now(),
      };
      const saved = await commit(value => value.notes.some(note => note.id === noteId && !note.trashed)
        ? { ...value, attachments: [...(value.attachments ?? noAttachments), attachment] }
        : value);
      return saved.attachments?.find(item => item.id === id) ?? null;
    },
    renameAttachment: async (id: string, name: string) => {
      const trimmed = name.trim();
      if (!trimmed) return false;
      const saved = await commit(value => ({
        ...value, attachments: (value.attachments ?? noAttachments).map(file => file.id === id ? { ...file, name: trimmed } : file),
      }));
      return saved.attachments?.some(file => file.id === id) ?? false;
    },
    removeAttachment: async (id: string) => {
      await commit(value => ({ ...value, attachments: (value.attachments ?? noAttachments).filter(file => file.id !== id) }));
    },
  };
}
