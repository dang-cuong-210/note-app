import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { CloudOff } from 'lucide-react';
import { useGuestData } from '@/hooks/useGuestData';
import { useAppData } from '@/hooks/useAppData';
import { ToastProvider } from '@/components/ToastProvider';
import { AuthProvider } from '@/components/AuthProvider';
import { TanookiLoading } from '@/components/TanookiBrand';
import { AuthScreen } from '@/components/AuthScreen';
import { Sidebar } from '@/components/Sidebar';
import { DesktopSidebar } from '@/components/DesktopSidebar';
import { TanookiDashboard } from '@/components/TanookiDashboard';
import { HabitTrackerDashboard } from '@/components/HabitTrackerDashboard';
import { PlannerWorkspace } from '@/components/PlannerWorkspace';
import { getPushReminderIntent } from '@/features/habits/pushNavigation.js';
import { NoteList } from '@/components/NoteList';
import { NoteEditor } from '@/components/NoteEditor';
import { DesktopEditorToolsPanel } from '@/components/DesktopEditorToolsPanel';
import { SettingsView } from '@/components/SettingsView';
import { RealtimeDiagnosticsPanel } from '@/components/RealtimeDiagnosticsPanel';
import { FolderSyncNotice } from '@/components/FolderSyncNotice';
import { MobileHome, MobileFoldersView } from '@/components/MobileHome';
import { MobileBottomNav, MobileMoreView, type MobileDestination } from '@/components/MobileAppNavigation';
import { useToast } from '@/contexts/ToastContext';
import { useAuth } from '@/contexts/AuthContext';
import type { ViewType } from '@/lib/navigation';
import type { Note } from '@/types';
import { getInitialView, getDashboardNoteDestination } from '@/lib/dashboardData.js';
import { reconcileDesktopSelection } from '@/lib/desktopSelection.js';
import { captureSettingsReturnContext, resolveSettingsReturnContext } from '@/lib/settingsNavigation.js';
import { captureMobileNoteOrigin, getMobileDestinationAfterView, getMobileFolderState, getMobileNewNoteState, getMobileNoteOriginLabel, getMobileSearchState, noteBelongsToMobileOrigin, resolveMobileNoteOrigin, shouldShowMobileBottomNav } from '@/lib/mobileNavigation.js';
import { getRecentNotes, loadRecentOpenTimes, recordRecentOpen } from '@/lib/recentNotes.js';
import { getDesktopViewLabel } from '@/lib/desktopWorkspace.js';
import { getAllTags, noteHasTag, searchNotes } from '@/lib/utils';
import { cleanupExpiredTrashedNotes, isExpiredTrashedNote } from '@/lib/trashRetention.js';
import { isMeaningfulNoteContent, shouldDiscardNewEmptyDraft } from '@/lib/editorBehavior.js';

type MobileNoteNavigationContext = {
  view: ViewType;
  selectedNoteId: string | null;
  mobileDestination: MobileDestination;
  searchQuery: string;
  openedNoteId?: string | null;
};

const GUEST_WORKSPACE_ID = 'tanooki-guest';

function AppContent() {
  const { user, loading } = useAuth();
  if (loading) return <TanookiLoading>Đang mở Tanooki…</TanookiLoading>;
  return <Workspace key={user ? `account:${user.id}` : GUEST_WORKSPACE_ID} />;
}

function Workspace() {
  const { user, signOut } = useAuth();
  const guest = !user;
  const workspaceId = user?.id ?? GUEST_WORKSPACE_ID;
  const accountData = useAppData(user?.id ?? null);
  const guestData = useGuestData(guest);
  const data = guest ? { ...accountData, ...guestData } : accountData;
  const [authOpen, setAuthOpen] = useState(false);
  const openAuth = () => {
    void guestData.flushAll().then(() => setAuthOpen(true)).catch(() => {});
  };
  const dataRef = useRef(data);
  dataRef.current = data;
  const { loaded: accountDataLoaded, online, permanentDelete } = data;
  const notesRef = useRef(data.notes);
  notesRef.current = data.notes;
  const trashCleanupAccountRef = useRef<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(() => window.innerWidth >= 1024);
  const [view, setView] = useState<ViewType>(() => getInitialView());
  const [pushHabitId, setPushHabitId] = useState<string | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [plannerProjectId, setPlannerProjectId] = useState<string | null>(null);
  const [plannerNoteReturn, setPlannerNoteReturn] = useState(false);
  const ephemeralDraftIds = useRef(new Set<string>());
  const meaningfulDraftIds = useRef(new Set<string>());
  const explicitlyTrashedDraftIds = useRef(new Set<string>());
  const mobileOriginMembershipRef = useRef<{ noteId: string; belongs: boolean } | null>(null);
  const [mobileNewNoteId, setMobileNewNoteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileDestination, setMobileDestination] = useState<MobileDestination>('home');
  const [recentOpenState, setRecentOpenState] = useState<{ accountId: string | null; times: Record<string, number> }>({ accountId: null, times: {} });
  const [recentReturn, setRecentReturn] = useState<{ view: ViewType; selectedNoteId: string | null; mobileDestination: MobileDestination; searchQuery: string; mobileNoteReturn?: MobileNoteNavigationContext | null } | null>(null);
  const [mobileNoteReturn, setMobileNoteReturn] = useState<MobileNoteNavigationContext | null>(null);
  const [settingsReturn, setSettingsReturn] = useState<{ view: ViewType; selectedNoteId: string | null; mobileDestination: MobileDestination; searchQuery: string } | null>(null);
  const [focusSearchPending, setFocusSearchPending] = useState(false);
  const [toolsPanelOpen, setToolsPanelOpen] = useState(false);
  const { toast } = useToast();
  useEffect(() => {
    if (!user?.id) return;
    const intent = getPushReminderIntent(window.location.search);
    if (!intent) return;
    setPushHabitId(intent.habitId);
    setView({ kind: 'habits' });
    setMobileDestination('more');
    setSelectedNoteId(null);
    const params = new URLSearchParams(window.location.search);
    params.delete('habit');
    params.delete('habitId');
    params.delete('habitReminder');
    window.history.replaceState(null, '', window.location.pathname +
      (params.toString() ? '?' + params.toString() : '') + window.location.hash);
  }, [user?.id]);

  useEffect(() => {
    if (view.kind !== 'habits' && pushHabitId) setPushHabitId(null);
  }, [view.kind, pushHabitId]);

  const recentOpenedAt = useMemo(
    () => recentOpenState.accountId === workspaceId ? recentOpenState.times : {},
    [recentOpenState.accountId, recentOpenState.times, workspaceId]
  );

  useEffect(() => {
    let storage: Storage | null = null;
    try { storage = window.localStorage; } catch { /* Recent tracking can remain in memory if storage is unavailable. */ }
    setRecentOpenState({ accountId: workspaceId, times: loadRecentOpenTimes(storage, workspaceId) });
  }, [workspaceId]);
  const diagnosticsPanel = import.meta.env.DEV ? (
    <RealtimeDiagnosticsPanel diagnostics={data.realtimeDiagnostics} />
  ) : null;
  useEffect(() => {
    const onResize = () => {
      const desktop = window.innerWidth >= 1024;
      setIsDesktop(desktop);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!focusSearchPending || view.kind !== 'all') return;
    const frame = window.requestAnimationFrame(() => {
      const input = Array.from(document.querySelectorAll<HTMLInputElement>('[data-global-search]'))
        .find((candidate) => candidate.getClientRects().length > 0);
      input?.focus();
      setFocusSearchPending(false);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusSearchPending, view]);

  useEffect(() => {
    if (data.syncConflicts > 0) {
      toast('A sync conflict was detected. Both versions were preserved as separate notes.');
      data.dismissSyncConflicts();
    }
  }, [data.syncConflicts]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user?.id || !accountDataLoaded) {
      trashCleanupAccountRef.current = null;
      return;
    }
    if (!online || !navigator.onLine || trashCleanupAccountRef.current === user.id) return;

    const accountId = user.id;
    let cancelled = false;
    let started = false;
    trashCleanupAccountRef.current = accountId;
    const cleanupTimer = window.setTimeout(() => {
      if (cancelled) return;
      started = true;
      void cleanupExpiredTrashedNotes(notesRef.current, {
        isOnline: () => !cancelled && online && navigator.onLine,
        isStillExpired: (candidate) => {
          const current = notesRef.current.find((note) => note.id === candidate.id);
          return current?.trashedAt === candidate.trashedAt && isExpiredTrashedNote(current);
        },
        permanentDelete: (id) => permanentDelete(id),
        onFailure: (id, error) => console.warn(`Expired trash cleanup failed for note ${id}:`, error),
      }).then((result) => {
        if ((result.failedIds.length > 0 || result.stoppedOffline) && trashCleanupAccountRef.current === accountId) {
          trashCleanupAccountRef.current = null;
        }
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(cleanupTimer);
      if (!started && trashCleanupAccountRef.current === accountId) {
        trashCleanupAccountRef.current = null;
      }
      if (!navigator.onLine && trashCleanupAccountRef.current === accountId) {
        trashCleanupAccountRef.current = null;
      }
    };
  }, [user?.id, accountDataLoaded, online, permanentDelete]);


  const getVisibleNotes = useCallback(() => {
    const visible = data.notes.filter((n) => {
      switch (view.kind) {
        case 'all': return !n.trashed && !n.archived;
        case 'recent': return !n.trashed && !n.archived;
        case 'pinned': return !n.trashed && !n.archived && n.pinned;
        case 'archived': return !n.trashed && n.archived;
        case 'trash': return n.trashed;
        case 'folder': return !n.trashed && !n.archived && n.folderId === view.id;
        case 'tag': return !n.trashed && !n.archived && noteHasTag(n, view.name);
        default: return false;
      }
    });
    const queryFiltered = searchQuery ? searchNotes(visible, searchQuery) : visible;
    return view.kind === 'recent' ? getRecentNotes(queryFiltered, recentOpenedAt) : queryFiltered;
  }, [data.notes, view, searchQuery, recentOpenedAt]);

  // Keep desktop selection inside the active note-list view, including when
  // note actions change membership (pin, archive, folder, or tag).
  useLayoutEffect(() => {
    if (!data.loaded || !isDesktop || view.kind === 'home' || view.kind === 'settings' || view.kind === 'habits' || view.kind === 'planner') return;
    const nextSelectedNoteId = reconcileDesktopSelection({
      notes: data.notes,
      view,
      selectedNoteId,
      candidateNotes: getVisibleNotes(),
    });
    if (nextSelectedNoteId !== selectedNoteId) setSelectedNoteId(nextSelectedNoteId);
  }, [view, data.loaded, data.notes, isDesktop, selectedNoteId, getVisibleNotes]);

  const selectedNote = data.notes.find((n) => n.id === selectedNoteId) || null;
  const existingTags = useMemo(() => getAllTags(data.notes).map(({ name }) => name), [data.notes]);

  useEffect(() => {
    if (!selectedNoteId) {
      mobileOriginMembershipRef.current = null;
      return;
    }
    if (isDesktop || mobileNoteReturn?.openedNoteId !== selectedNoteId) return;
    const currentNote = data.notes.find((note) => note.id === selectedNoteId);
    if (!currentNote) return;
    const belongsToOrigin = noteBelongsToMobileOrigin(currentNote, mobileNoteReturn);
    const previousMembership = mobileOriginMembershipRef.current;
    if (!previousMembership || previousMembership.noteId !== selectedNoteId) {
      mobileOriginMembershipRef.current = { noteId: selectedNoteId, belongs: belongsToOrigin };
      return;
    }
    mobileOriginMembershipRef.current = { noteId: selectedNoteId, belongs: belongsToOrigin };
    if (!previousMembership.belongs || belongsToOrigin) return;

    const destination = resolveMobileNoteOrigin({ origin: mobileNoteReturn, notes: data.notes, folders: data.folders });
    setMobileNewNoteId(null);
    setSelectedNoteId(null);
    setView(destination.view);
    setMobileDestination(destination.mobileDestination);
    setSearchQuery(destination.searchQuery);
    setMobileNoteReturn(null);
  }, [isDesktop, selectedNoteId, mobileNoteReturn, data.notes, data.folders]);

  const handleOpenTag = (tag: string) => {
    setView({ kind: 'tag', name: tag });
    setSearchQuery('');
    setSelectedNoteId(null);
    setMobileDestination('search');
  };

  const registerNewDraft = useCallback((note: Note) => {
    ephemeralDraftIds.current.add(note.id);
    return note;
  }, []);
  const markDraftMeaningful = useCallback((id: string) => {
    if (ephemeralDraftIds.current.has(id)) meaningfulDraftIds.current.add(id);
  }, []);
  const handleNoteUpdate = useCallback((id: string, title: string, content: string) => {
    if (isMeaningfulNoteContent(title, content, dataRef.current.getAttachmentsForNote(id).length > 0)) markDraftMeaningful(id);
    dataRef.current.updateNoteContent(id, title, content);
  }, [markDraftMeaningful]);
  const finishEditorSession = useCallback((id: string) => {
    const explicitlyTrashed = explicitlyTrashedDraftIds.current.delete(id);
    const isEphemeral = ephemeralDraftIds.current.delete(id);
    const wasMeaningful = meaningfulDraftIds.current.delete(id);
    if (shouldDiscardNewEmptyDraft({ createdInSession: isEphemeral, everMeaningful: wasMeaningful, explicitlyDeleted: explicitlyTrashed })) {
      void dataRef.current.discardEmptyNoteDraft(id).catch((error) => {
        console.warn('Empty draft cleanup failed:', error);
      });
    }
  }, []);

  const editorVisible = Boolean(selectedNoteId) && view.kind !== 'settings' && view.kind !== 'habits' && view.kind !== 'planner' && view.kind !== 'trash' &&
    !(isDesktop && view.kind === 'home') &&
    !( !isDesktop && (mobileDestination === 'folders' || mobileDestination === 'more' || (mobileDestination === 'home' && view.kind === 'home')) );
  const activeEditorSessionRef = useRef<{ id: string | null; visible: boolean }>({ id: null, visible: false });
  useEffect(() => {
    const previous = activeEditorSessionRef.current;
    activeEditorSessionRef.current = { id: selectedNoteId, visible: editorVisible };
    if (previous.id && previous.visible && (previous.id !== selectedNoteId || !editorVisible)) {
      finishEditorSession(previous.id);
    }
  }, [selectedNoteId, editorVisible, finishEditorSession]);

  const handleViewChange = (v: ViewType) => {
    if (v.kind !== 'all' && v.kind !== 'archived') setPlannerNoteReturn(false);
    if (guest && v.kind === 'habits') {
      openAuth();
      return;
    }
    if (v.kind === 'settings') {
      setSettingsReturn((current) => captureSettingsReturnContext({ view, selectedNoteId, mobileDestination, searchQuery }, current));
    } else if (view.kind === 'settings') {
      setSettingsReturn(null);
    }
    setView(v);
    setMobileDestination(getMobileDestinationAfterView(v));
    if (v.kind !== 'settings') setSearchQuery('');
    if (v.kind === 'settings' || v.kind === 'habits' || v.kind === 'planner' || v.kind === 'home' || v.kind === 'recent' || v.kind === 'folder') setSelectedNoteId(null);
  };

  const handleSearchSubmit = (query: string) => {
    const destination = getMobileSearchState(query);
    setSearchQuery(destination.query);
    setView(destination.view);
    setMobileDestination(destination.destination);
    setSelectedNoteId(destination.selectedNoteId);
    if (!isDesktop) setFocusSearchPending(true);
  };

  const handleAddNote = () => {
    const folderId = view.kind === 'folder' ? view.id : null;
    const note = registerNewDraft(data.addNote(folderId));
    setSelectedNoteId(note.id);
  };

  const handleDashboardAddNote = () => {
    const folderId = view.kind === 'folder' ? view.id : null;
    const note = registerNewDraft(data.addNote(folderId));
    if (view.kind !== 'folder') setView({ kind: 'all' });
    setSelectedNoteId(note.id);
  };

  const handleTrash = (id: string) => {
    if (selectedNoteId === id) explicitlyTrashedDraftIds.current.add(id);
    else {
      ephemeralDraftIds.current.delete(id);
      meaningfulDraftIds.current.delete(id);
    }
    data.trashNote(id);
    if (selectedNoteId === id) {
      if (!isDesktop) {
        const destination = resolveMobileNoteOrigin({ origin: mobileNoteReturn, notes: data.notes, folders: data.folders });
        setMobileNewNoteId(null);
        setSelectedNoteId(null);
        setView(destination.view);
        setMobileDestination(destination.mobileDestination);
        setSearchQuery(destination.searchQuery);
        setMobileNoteReturn(null);
      } else {
        const remaining = getVisibleNotes().filter((n) => n.id !== id);
        setSelectedNoteId(remaining[0]?.id || null);
      }
    }
    toast('Note moved to trash', {
      label: 'Undo',
      onClick: () => data.restoreNote(id),
    });
  };

  const handleRestore = (id: string) => {
    data.restoreNote(id);
    toast('Note restored');
  };

  const handlePermanentDelete = async (id: string) => {
    try {
      await data.permanentDelete(id);
      if (selectedNoteId === id) setSelectedNoteId(null);
      toast('Note permanently deleted');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Note deletion failed';
      toast(message);
      throw error;
    }
  };

  const handleDuplicate = async (id: string) => {
    const duplicateOrigin = !isDesktop
      ? (mobileNoteReturn ?? captureMobileNoteOrigin({ view, selectedNoteId: null, mobileDestination, searchQuery }, null, false, id))
      : null;
    try {
      const copy = await data.duplicateNote(id);
      if (copy) {
        if (duplicateOrigin) setMobileNoteReturn({ ...duplicateOrigin, openedNoteId: copy.id });
        setMobileNewNoteId(null);
        setSelectedNoteId(copy.id);
        toast('Note duplicated');
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not duplicate note.');
    }
  };

  const handleSelectNote = (id: string) => {
    if (plannerNoteReturn) setPlannerNoteReturn(false);
    if (!isDesktop) {
      setMobileNoteReturn((current) => captureMobileNoteOrigin({ view, selectedNoteId, mobileDestination, searchQuery }, current, false, id));
    }
    setMobileNewNoteId(null);
    recordNoteOpen(id);
    setSelectedNoteId(id);
  };

  function recordNoteOpen(id: string) {
    let storage: Storage | null = null;
    try { storage = window.localStorage; } catch { /* Keep opening functional when browser storage is unavailable. */ }
    const currentTimes = recentOpenState.accountId === workspaceId ? recentOpenState.times : loadRecentOpenTimes(storage, workspaceId);
    const result = recordRecentOpen(storage, workspaceId, id, Date.now(), currentTimes);
    if (result.recorded || recentOpenState.accountId !== workspaceId) setRecentOpenState({ accountId: workspaceId, times: result.times });
  }

  const handleNavigateRecent = () => {
    if (isDesktop) {
      handleViewChange({ kind: 'recent' });
      return;
    }
    setRecentReturn({ view, selectedNoteId, mobileDestination, searchQuery, mobileNoteReturn });
    setView({ kind: 'recent' });
    setMobileDestination('search');
    setSearchQuery('');
    setSelectedNoteId(null);
  };

  const handleBackFromRecent = () => {
    if (!recentReturn) {
      openMobileHome();
      return;
    }
    setView(recentReturn.view);
    setSelectedNoteId(recentReturn.selectedNoteId);
    setMobileDestination(recentReturn.mobileDestination);
    setSearchQuery(recentReturn.searchQuery);
    setMobileNoteReturn(recentReturn.mobileNoteReturn ?? null);
    setRecentReturn(null);
  };

  const handleBackFromSettings = () => {
    const destination = resolveSettingsReturnContext({
      origin: settingsReturn,
      notes: data.notes,
      folders: data.folders,
      isDesktop,
    });
    setSettingsReturn(null);
    setView(destination.view);
    setSelectedNoteId(destination.selectedNoteId);
    setMobileDestination(destination.mobileDestination);
    setSearchQuery(destination.searchQuery);
  };

  // Keyboard shortcuts for common note actions.
  const addNoteShortcut = useCallback((folderId: string | null = null) => registerNewDraft(dataRef.current.addNote(folderId)), [registerNewDraft]);
  const dataLoaded = data.loaded;
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (authOpen) return;
      const target = event.target as HTMLElement | null;
      const isTyping = Boolean(
        target?.isContentEditable ||
          target?.closest('input, textarea, select, [contenteditable="true"]')
      );
      const modifier = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();

      if (modifier && key === 'k') {
        if (isTyping) return;
        const searchInput = Array.from(document.querySelectorAll<HTMLInputElement>('[data-global-search]'))
          .find((input) => input.getClientRects().length > 0);
        if (searchInput) {
          event.preventDefault();
          searchInput.focus();
        }
        return;
      }

      if (modifier && key === 'n') {
        event.preventDefault();
        if (
          isTyping ||
          !dataLoaded ||
          view.kind === 'trash' ||
          view.kind === 'settings' ||
          view.kind === 'archived'
        ) return;
        const folderId = view.kind === 'folder' ? view.id : null;
        const note = addNoteShortcut(folderId);
        if (view.kind === 'home') setView({ kind: 'all' });
        setSelectedNoteId(note.id);
        return;
      }

      if (isTyping) return;

      if (event.key === 'Escape') {
        if (searchQuery) {
          setSearchQuery('');
          return;
        }
        if (sidebarOpen) {
          setSidebarOpen(false);
          return;
        }
        if (window.innerWidth < 1024 && selectedNoteId) setSelectedNoteId(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [addNoteShortcut, dataLoaded, searchQuery, selectedNoteId, sidebarOpen, authOpen, view]);

  if (guest && guestData.error === 'load') {
    return (
      <div className="grid min-h-screen place-content-center gap-3 p-6 text-center">
        <p role="alert">Không thể mở bộ nhớ trên trình duyệt.</p>
        <button type="button" className="tanooki-button-ghost" onClick={() => void guestData.retry()}>Thử lại</button>
        <button type="button" className="tanooki-button-ghost" onClick={openAuth}>Đăng nhập / Đăng ký</button>
        {authOpen && <AuthScreen onClose={() => setAuthOpen(false)} />}
      </div>
    );
  }

  if (!data.loaded) {
    return (
      <>
        <TanookiLoading>{guest ? 'Đang mở ghi chú trên thiết bị…' : 'Đang đồng bộ ghi chú của bạn…'}</TanookiLoading>
        {diagnosticsPanel}
      </>
    );
  }

  const showHome = view.kind === 'home' && isDesktop;
  const showMobileHome = !isDesktop && mobileDestination === 'home' && view.kind === 'home';
  const showMobileFolders = !isDesktop && mobileDestination === 'folders';
  const showMobileMore = !isDesktop && mobileDestination === 'more' && view.kind !== 'settings' && view.kind !== 'habits' && view.kind !== 'planner';
  const showMobileWorkspace = !isDesktop && !selectedNoteId && mobileDestination === 'search' && (view.kind === 'folder' || view.kind === 'archived');
  const showHabits = view.kind === 'habits';
  const showPlanner = view.kind === 'planner';
  const showEditor = view.kind !== 'settings' && view.kind !== 'habits' && view.kind !== 'planner' && view.kind !== 'trash' && !showHome && !showMobileHome && !showMobileFolders && !showMobileMore && !showMobileWorkspace;
  const showSettings = view.kind === 'settings';
  const showMobileBottomNav = !showHabits && !showPlanner && !showSettings && shouldShowMobileBottomNav(isDesktop, selectedNoteId, view) && mobileDestination !== 'all' && view.kind !== 'trash' && view.kind !== 'recent' && !showMobileWorkspace;

  const openMobileSearch = () => {
    setMobileDestination('search');
    setView({ kind: 'all' });
    setSelectedNoteId(null);
    setFocusSearchPending(true);
  };
  const openMobileHome = () => {
    setPlannerNoteReturn(false);
    setMobileDestination('home');
    setView({ kind: 'home' });
    setSearchQuery('');
    setSelectedNoteId(null);
  };
  const openMobileFolders = () => {
    setMobileDestination('folders');
    setSelectedNoteId(null);
  };
  const openMobileFolderFromOverview = (id: string) => {
    const destination = getMobileFolderState(id);
    setView(destination.view);
    setMobileDestination(destination.destination);
    setSearchQuery('');
    setSelectedNoteId(null);
  };
  const handleBackFromMobileFolder = () => {
    if (view.kind === 'folder') {
      const parentId = data.folders.find((folder) => folder.id === view.id)?.parentId;
      if (parentId && data.folders.some((folder) => folder.id === parentId)) {
        setView({ kind: 'folder', id: parentId });
        setMobileDestination('search');
        setSelectedNoteId(null);
        return;
      }
    }
    openMobileHome();
  };
  const createMobileNote = () => {
    if (!isDesktop) {
      setMobileNoteReturn((current) => captureMobileNoteOrigin(
        { view, selectedNoteId, mobileDestination, searchQuery },
        current,
        editorVisible,
      ));
    }
    const note = registerNewDraft(data.addNote(null));
    setMobileNewNoteId(note.id);
    const destination = getMobileNewNoteState(note.id);
    setView(destination.view);
    setMobileDestination(destination.destination);
    setSelectedNoteId(destination.selectedNoteId);
  };
  const createMobileWorkspaceNote = () => {
    if (view.kind !== 'folder') {
      createMobileNote();
      return;
    }
    if (!isDesktop) {
      setMobileNoteReturn((current) => captureMobileNoteOrigin(
        { view, selectedNoteId, mobileDestination, searchQuery },
        current,
        editorVisible,
      ));
    }
    const note = registerNewDraft(data.addNote(view.id));
    setMobileNewNoteId(note.id);
    setSelectedNoteId(note.id);
  };
  const deleteMobileWorkspaceFolder = (id: string) => {
    data.removeFolder(id);
    if (view.kind === 'folder' && view.id === id) openMobileHome();
  };

  return (
    <div className="tanooki-app-shell h-screen flex overflow-hidden relative" data-guest={guest || undefined} style={{ backgroundColor: 'var(--bg)' }}>
      {guest && (
        <header className="tanooki-guest-bar">
          <span>Chế độ khách <small>· Lưu trên trình duyệt này</small></span>
          <button type="button" className="tanooki-button-ghost" onClick={openAuth}>Đăng nhập / Đăng ký</button>
        </header>
      )}
      {guest && guestData.error === 'save' && (
        <div className="tanooki-guest-bar" role="alert">
          <span>Chưa lưu được thay đổi.</span>
          <button type="button" className="tanooki-button-ghost" onClick={() => void guestData.retry()}>Thử lưu lại</button>
        </div>
      )}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <FolderSyncNotice conflicts={data.folderConflicts} error={data.folderSyncError} onResolve={data.resolveFolderConflict} />
      {/* The note editor already has a Back button on mobile. */}
            {/* Sidebar - desktop */}
      <div className="hidden lg:flex border-r" style={{ borderColor: 'var(--border)' }}>
        <DesktopSidebar
          notes={data.notes}
          folders={data.folders}
          currentView={view}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onSearchSubmit={handleSearchSubmit}
          onViewChange={handleViewChange}
          onAddNote={handleDashboardAddNote}
          onAddFolder={data.addFolder}
          onRenameFolder={data.renameFolder}
          onDeleteFolder={data.removeFolder}
          onSignOut={guest ? undefined : signOut}
          hideSearch={isDesktop}
        />
      </div>

      {/* Sidebar - mobile drawer */}
      {sidebarOpen && (
        <>
          <div
            className="fixed inset-0 bg-black/30 z-30 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="fixed left-0 top-0 bottom-0 w-72 z-40 lg:hidden animate-slide-in shadow-2xl">
            <Sidebar
              notes={data.notes}
              folders={data.folders}
              currentView={view}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
              onViewChange={handleViewChange}
              onAddFolder={data.addFolder}
              onRenameFolder={data.renameFolder}
              onDeleteFolder={data.removeFolder}
              onClose={() => setSidebarOpen(false)}
              userEmail={user?.email}
              onSignOut={signOut}
            />
          </aside>
        </>
      )}

      {/* Main area */}
      <main className="max-lg:w-full max-lg:min-w-0 max-lg:max-w-full flex-1 min-w-0 flex overflow-hidden relative">
        {/* Offline indicator */}
        {!guest && !data.online && (
          <div
            className="fixed top-0 left-0 right-0 z-50 flex items-center justify-center gap-2 py-1.5 text-xs"
            style={{ backgroundColor: 'var(--warning)', color: 'white' }}
          >
            <CloudOff size={14} />
            Offline — changes will sync when reconnected
          </div>
        )}

        {showHabits && user ? (
          <HabitTrackerDashboard userId={user.id} onBackToHome={openMobileHome} initialHabitId={pushHabitId} />
        ) : showPlanner ? (
          <PlannerWorkspace
            key={user?.id ?? 'tanooki-guest'}
            userId={user?.id ?? null} onBackToHome={openMobileHome}
            notes={data.notes} initialProjectId={plannerProjectId} onProjectChange={setPlannerProjectId}
            onOpenNote={(id) => {
              const note = data.notes.find(n => n.id === id && !n.trashed);
              if (!note) { toast('Không tìm thấy ghi chú này.'); return; }
              setPlannerNoteReturn(true);
              setMobileNoteReturn(null);
              recordNoteOpen(id);
              setView({ kind: note.archived ? 'archived' : 'all' });
              setMobileDestination('search');
              setSelectedNoteId(id);
            }}
          />
        ) : showHome ? (
          <TanookiDashboard workspaceId={workspaceId}             notes={data.notes}
            folders={data.folders}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onSearchSubmit={handleSearchSubmit}
            onViewChange={handleViewChange}
            onOpenNote={(id) => { recordNoteOpen(id); const destination = getDashboardNoteDestination(id); setView(destination.view); setSelectedNoteId(destination.selectedNoteId); }}
            recentOpenedAt={recentOpenedAt}
            onTogglePin={data.togglePin}
            onTrash={handleTrash}
            onDuplicate={handleDuplicate}
            onArchive={data.archiveNote}
            onMove={data.moveNote}
            onRenameFolder={data.renameFolder}
            onDeleteFolder={data.removeFolder}
          />
        ) : showMobileHome ? (
          <MobileHome
            notes={data.notes}
            folders={data.folders}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onSearchSubmit={handleSearchSubmit}
            onOpenNote={(id) => {
              setMobileNoteReturn((current) => captureMobileNoteOrigin({ view, selectedNoteId, mobileDestination, searchQuery }, current, false, id));
              recordNoteOpen(id);
              const destination = getDashboardNoteDestination(id);
              setView(destination.view);
              setMobileDestination('home');
              setSelectedNoteId(destination.selectedNoteId);
            }}
            onOpenView={(destination) => {
              if (destination.kind === 'all') {
                setView(destination);
                setMobileDestination('all');
                setSearchQuery('');
                setSelectedNoteId(null);
                return;
              }
              handleViewChange(destination);
            }}
            onOpenFolders={openMobileFolders}
            onOpenFolder={openMobileFolderFromOverview}
            onTogglePin={data.togglePin}
            onTrash={handleTrash}
            onDuplicate={handleDuplicate}
            onArchive={data.archiveNote}
            onMove={data.moveNote}
            onRenameFolder={data.renameFolder}
            onDeleteFolder={deleteMobileWorkspaceFolder}
          />
        ) : showMobileFolders ? (
          <MobileFoldersView
            workspaceId={workspaceId}
            folders={data.folders}
            notes={data.notes}
            onBack={openMobileHome}
            onOpenFolder={openMobileFolderFromOverview}
            onAddFolder={data.addFolder}
            onRenameFolder={data.renameFolder}
            onDeleteFolder={deleteMobileWorkspaceFolder}
          />
        ) : showMobileMore ? (
          <MobileMoreView
            onNavigate={(destination) => {
              if (guest && destination.kind === 'habits') {
                openAuth();
                return;
              }
              if (destination.kind === 'settings') {
                setSettingsReturn((current) => captureSettingsReturnContext({ view, selectedNoteId, mobileDestination, searchQuery }, current));
              }
              setView(destination);
              setMobileDestination(getMobileDestinationAfterView(destination));
              setSelectedNoteId(null);
            }}
            onSignOut={guest ? undefined : signOut}
          />
        ) : showMobileWorkspace ? (
          <NoteList
            notes={data.notes}
            folders={data.folders}
            view={view}
            settings={data.settings}
            selectedNoteId={selectedNoteId}
            onSelectNote={handleSelectNote}
            onAddNote={createMobileWorkspaceNote}
            onTogglePin={data.togglePin}
            onTrash={handleTrash}
            onRestore={handleRestore}
            onPermanentDelete={handlePermanentDelete}
            onDuplicate={handleDuplicate}
            onArchive={data.archiveNote}
            onMove={data.moveNote}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            mobileWorkspaceMode
            onBackToHome={handleBackFromMobileFolder}
            onOpenFolder={(id) => { setView({ kind: 'folder', id }); setMobileDestination('search'); setSelectedNoteId(null); }}
            onAddFolder={data.addFolder}
            onRenameFolder={data.renameFolder}
            onDeleteFolder={deleteMobileWorkspaceFolder}
            hideAddButton
            mobileMode
            contextTitle={getDesktopViewLabel(view, data.folders)}
          />
        ) : showSettings ? (
          <div className="tanooki-mobile-settings-wrap">
          <SettingsView
            settings={data.settings}
            notes={data.notes}
            folders={data.folders}
            onUpdateSettings={data.updateSettings}
            onImport={data.importData}
            onBack={handleBackFromSettings}
            userEmail={user?.email ?? null}
            userId={user?.id ?? null}
            onGuestSignIn={guest ? openAuth : undefined}
            online={data.online}
            syncing={data.syncing}
            syncConflicts={data.syncConflicts + data.folderConflicts.length}
            onSyncNow={data.flushAll}
            onSignOut={signOut}
          />
          </div>
        ) : showEditor ? (
          <>
            {/* Notes list panel */}
            <div
              className={`${
                selectedNoteId ? 'hidden lg:flex' : 'flex'
              } w-full max-lg:min-w-0 max-lg:max-w-full ${isDesktop && (view.kind === 'all' || view.kind === 'folder') ? 'lg:w-[360px] xl:w-[390px] 2xl:w-[410px]' : 'lg:w-[300px] xl:w-[320px] 2xl:w-[340px]'} flex-shrink-0 border-r flex-col relative`}
              style={{ borderColor: 'var(--border)' }}
            >
              <NoteList
                notes={data.notes}
                folders={data.folders}
                attachments={data.attachments}
                view={view}
                onOpenFolder={(id) => handleViewChange({ kind: 'folder', id })}
                onAddFolder={data.addFolder}
                            onOpenSidebar={() => setSidebarOpen(true)}
                settings={data.settings}
                selectedNoteId={selectedNoteId}
                onSelectNote={handleSelectNote}
                onAddNote={handleAddNote}
                onTogglePin={data.togglePin}
                onTrash={handleTrash}
                onRestore={handleRestore}
                onPermanentDelete={handlePermanentDelete}
                onDuplicate={handleDuplicate}
                onArchive={data.archiveNote}
                onMove={data.moveNote}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                searchAccountId={workspaceId}
            mobileRecentMode={!isDesktop && view.kind === 'recent'}
            recentOpenedAt={recentOpenedAt}
            onBackFromRecent={handleBackFromRecent}
                mobileSearchMode={!isDesktop && mobileDestination === 'search' && view.kind === 'all'}
                mobileAllNotesMode={!isDesktop && mobileDestination === 'all' && view.kind === 'all'}
                onBackToHome={openMobileHome}
                hideAddButton={showMobileBottomNav || isDesktop}
                desktopMode={isDesktop}
                mobileMode={!isDesktop}
                contextTitle={getDesktopViewLabel(view, data.folders)}
              />
            </div>

            {/* Editor panel */}
        <div className={`${selectedNoteId ? 'flex' : 'hidden lg:flex'} max-lg:w-full max-lg:min-w-0 max-lg:max-w-full flex-1 min-w-0 overflow-hidden`}>
              <NoteEditor
                note={selectedNote}
                guest={guest}
                folders={data.folders}
                attachments={data.getAttachmentsForNote(selectedNote?.id || '')}
                onUpdate={handleNoteUpdate}
                onNoteMeaningful={markDraftMeaningful}
                onTogglePin={data.togglePin}
                onTrash={handleTrash}
                onMove={data.moveNote}
                onArchive={data.archiveNote}
                onAddAttachment={async (id, file) => {
                  const attachment = await data.addAttachment(id, file);
                  if (attachment) markDraftMeaningful(id);
                  return attachment;
                }}
                onRemoveAttachment={data.removeAttachment}
                onRenameAttachment={data.renameAttachment}
                onDuplicate={handleDuplicate}
                onBack={() => {
                  if (plannerNoteReturn) {
                    setPlannerNoteReturn(false);
                    setSelectedNoteId(null);
                    setView({ kind: 'planner' });
                    setMobileDestination('more');
                    return;
                  }
                  if (isDesktop) {
                    setMobileNewNoteId(null);
                    setSelectedNoteId(null);
                    return;
                  }
                  const destination = resolveMobileNoteOrigin({ origin: mobileNoteReturn, notes: data.notes, folders: data.folders });
                  setMobileNewNoteId(null);
                  setView(destination.view);
                  setSelectedNoteId(destination.selectedNoteId);
                  setMobileDestination(destination.mobileDestination);
                  setSearchQuery(destination.searchQuery);
                  setMobileNoteReturn(null);
                }}
                onCreateNote={createMobileNote}
                onNavigateRecent={handleNavigateRecent}
                desktopPresentation={isDesktop}
                startInWritingMode={!isDesktop && mobileNewNoteId === selectedNote?.id}
                breadcrumb={getDesktopViewLabel(view, data.folders)}
                mobileBackLabel={plannerNoteReturn ? 'Planner' : getMobileNoteOriginLabel(mobileNoteReturn, data.folders)}
                onToggleToolsPanel={() => setToolsPanelOpen((open) => !open)}
                toolsPanelOpen={toolsPanelOpen}
                existingTags={existingTags}
                onOpenTag={handleOpenTag}
              />
            </div>
          </>
        ) : (
          /* Trash view - just the list */
          <div className="w-full flex flex-col relative">
            <NoteList
              notes={data.notes}
              folders={data.folders}
              view={view}
              settings={data.settings}
              selectedNoteId={selectedNoteId}
              onSelectNote={handleSelectNote}
              onAddNote={handleAddNote}
              onTogglePin={data.togglePin}
              onTrash={handleTrash}
              onRestore={handleRestore}
              onPermanentDelete={handlePermanentDelete}
              onDuplicate={handleDuplicate}
              onArchive={data.archiveNote}
              onMove={data.moveNote}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              mobileTrashMode={!isDesktop && view.kind === 'trash'}
              onBackToHome={openMobileHome}
              hideAddButton={showMobileBottomNav}
              desktopMode={isDesktop}
                mobileMode={!isDesktop}
              contextTitle={getDesktopViewLabel(view, data.folders)}
            />
          </div>
        )}
      </main>
      {isDesktop && selectedNote && view.kind !== 'home' && view.kind !== 'settings' && view.kind !== 'trash' && (
        <DesktopEditorToolsPanel
          note={selectedNote}
          folders={data.folders}
          attachments={data.getAttachmentsForNote(selectedNote.id)}
          onClose={() => setToolsPanelOpen(false)}
          isOpen={toolsPanelOpen}
          onArchive={data.archiveNote}
          onMove={data.moveNote}
          onOpenTag={handleOpenTag}
        />
      )}
      {showMobileBottomNav && (
        <MobileBottomNav
          active={mobileDestination}
          onHome={openMobileHome}
          onSearch={openMobileSearch}
          onNew={createMobileNote}
          onFolders={() => { setMobileDestination('folders'); setSelectedNoteId(null); }}
          onMore={() => {
            setMobileDestination('more');
            setSelectedNoteId(null);
          }}
        />
      )}
      {diagnosticsPanel}
      </div>
      {authOpen && <AuthScreen onClose={() => setAuthOpen(false)} />}
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <AppContent />
      </ToastProvider>
    </AuthProvider>
  );
}

