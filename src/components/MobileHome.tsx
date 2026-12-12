import { supabase } from '@/lib/supabase';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Archive, ArchiveRestore, ArrowLeft, CalendarCheck, Check, ChevronRight, Copy, Edit3, FileText, Folder, FolderKanban, Palette, Pin, PinOff, Plus, Search, Settings, Sparkles, Trash2, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Folder as FolderRecord, Note } from '@/types';
import type { ViewType } from '@/lib/navigation';
import { getMobileHomeCounts, getMobileHomeFolderCount, getMatchingMobileHomeFolders } from '@/lib/mobileHome.js';
import { TanookiMark } from '@/components/TanookiBrand';
import { MobileCreateFolderSheet, MobileFolderRenameSheet } from '@/components/MobileEditorSheets';
import { MobileContextPopover } from '@/components/MobileContextPopover';
import { useMobileLongPress, type MobileContextTarget } from '@/components/useMobileLongPress';
import { LiveSearchResults } from '@/components/LiveSearchResults';
import { getFolderDisplayPath, getFolderHierarchy } from '@/lib/folderHierarchy.js';

interface MobileHomeProps {
  notes: Note[];
  folders: FolderRecord[];
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSearchSubmit: (query: string) => void;
  onOpenNote: (id: string) => void;
  onOpenView: (view: ViewType) => void;
  onOpenFolders: () => void;
  onOpenFolder: (id: string) => void;
  onTogglePin: (id: string) => void;
  onTrash: (id: string) => void;
  onDuplicate: (id: string) => void;
  onArchive: (id: string, archived: boolean) => void;
  onMove: (id: string, folderId: string | null) => void;
  onRenameFolder: (id: string, name: string) => void;
  onDeleteFolder: (id: string) => void;
}

export function MobileHome({ notes, folders, searchQuery, onSearchChange, onSearchSubmit, onOpenNote, onOpenView, onOpenFolders, onOpenFolder, onTogglePin, onTrash, onDuplicate, onArchive, onMove, onRenameFolder, onDeleteFolder }: MobileHomeProps) {
  const [contextTarget, setContextTarget] = useState<MobileContextTarget | null>(null);
  const [contextClosing, setContextClosing] = useState(false);
  const [renameFolderTarget, setRenameFolderTarget] = useState<MobileContextTarget | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const contextCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeContext = (afterClose?: () => void) => {
    if (!contextTarget) return;
    if (contextCloseTimer.current) clearTimeout(contextCloseTimer.current);
    setContextClosing(true);
    contextCloseTimer.current = setTimeout(() => {
      setContextTarget(null);
      setContextClosing(false);
      setMoveOpen(false);
      contextCloseTimer.current = null;
      afterClose?.();
    }, 150);
  };
  const longPressHandlers = useMobileLongPress((target) => {
    if (contextCloseTimer.current) clearTimeout(contextCloseTimer.current);
    contextCloseTimer.current = null;
    setContextClosing(false);
    setMoveOpen(false);
    setContextTarget(target);
  });
  useEffect(() => () => { if (contextCloseTimer.current) clearTimeout(contextCloseTimer.current); }, []);
  const counts = useMemo(() => getMobileHomeCounts(notes), [notes]);
  const folderMatches = useMemo(() => getMatchingMobileHomeFolders(folders, searchQuery), [folders, searchQuery]);
  const folderHierarchy = useMemo(() => getFolderHierarchy(folders), [folders]);
  const matchingFolderIds = useMemo(() => new Set(folderMatches.map((folder) => folder.id)), [folderMatches]);
  const searching = Boolean(searchQuery.trim());
  const activeNotes = useMemo(() => notes.filter((note) => !note.trashed && !note.archived), [notes]);

  return <div className="tanooki-mobile-home" {...longPressHandlers}>
    <header className="tanooki-mobile-home-header">
      <button type="button" className="tanooki-mobile-home-brand" onClick={() => window.location.reload()} aria-label="Tải lại Tanooki" title="Tải lại Tanooki"><TanookiMark /><span>Tanooki</span></button>
      <button type="button" className="tanooki-mobile-home-settings" onClick={() => onOpenView({ kind: 'settings' })} aria-label="Mở cài đặt" title="Cài đặt"><Settings size={23} aria-hidden="true" /></button>
      <label className="tanooki-mobile-home-search">
        <Search size={22} aria-hidden="true" />
        <input data-global-search value={searchQuery} onChange={(event) => onSearchChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }} placeholder="Tìm kiếm ghi chú, thư mục..." aria-label="Tìm kiếm ghi chú, thư mục" />
      </label>
    </header>

    <div className="tanooki-mobile-home-scroll">
      {searching ? <div className="tanooki-mobile-home-search-results">
        {folderMatches.length > 0 && <section className="tanooki-mobile-home-match-section" aria-label="Thư mục phù hợp">
          <h2>Thư mục</h2>
          <div className="tanooki-mobile-home-grouped-card">
            {folderHierarchy.filter(({ folder }) => matchingFolderIds.has(folder.id)).map(({ folder, depth }) => <FolderRow key={folder.id} folder={folder} depth={depth} context={depth ? getFolderDisplayPath(folders, folder.id) : undefined} count={getMobileHomeFolderCount(notes, folder.id)} onClick={() => onOpenFolder(folder.id)} />)}
          </div>
        </section>}
        <LiveSearchResults notes={activeNotes} query={searchQuery} onOpenNote={onOpenNote} onShowAll={onSearchSubmit} />
      </div> : <>
        <button type="button" className="tanooki-mobile-home-all-notes" onClick={() => onOpenView({ kind: 'all' })}>
          <span className="tanooki-mobile-home-all-icon"><FileText size={27} aria-hidden="true" /></span>
          <strong>Tất cả ghi chú</strong>
          <span className="tanooki-mobile-home-count">{counts.active}</span>
          <ChevronRight size={23} aria-hidden="true" />
        </button>

        <div className="tanooki-mobile-home-grouped-card tanooki-mobile-home-habit-entry">
          <HomeViewRow icon={CalendarCheck} label="Thói quen" iconClass="is-habits" onClick={() => onOpenView({ kind: 'habits' })} />
        </div>

        <div className="tanooki-mobile-home-grouped-card tanooki-mobile-home-habit-entry">
          <HomeViewRow icon={FolderKanban} label="Planner" iconClass="is-planner" onClick={() => onOpenView({ kind: 'planner' })} />
        </div>

        <div className="tanooki-mobile-home-grouped-card tanooki-mobile-home-habit-entry">
          <HomeViewRow icon={Folder} label="Sổ tay" count={folders.length} iconClass="is-folder" onClick={onOpenFolders} />
        </div>

        <div className="tanooki-mobile-home-grouped-card tanooki-mobile-home-archive-group">
          <HomeViewRow icon={Archive} label="Lưu trữ" count={counts.archived} iconClass="is-archive" onClick={() => onOpenView({ kind: 'archived' })} />
          <HomeViewRow icon={Trash2} label="Đã xóa gần đây" count={counts.trashed} iconClass="is-trash" onClick={() => onOpenView({ kind: 'trash' })} />
        </div>
      </>}
    </div>

    <MobileContextPopover target={contextTarget} closing={contextClosing} onClose={() => closeContext()} labelledBy="mobile-home-context-menu">
      {contextTarget?.kind === 'note' ? (() => {
        const note = notes.find((item) => item.id === contextTarget.id && !item.trashed && !item.archived);
        if (!note) return null;
        const run = (action: () => void) => closeContext(action);
        return <>
          <button type="button" role="menuitem" onClick={() => run(() => onTogglePin(note.id))}>{note.pinned ? <PinOff size={18} /> : <Pin size={18} />}<span>{note.pinned ? 'Bỏ ghim' : 'Ghim'}</span></button>
          <button type="button" role="menuitem" onClick={() => setMoveOpen((open) => !open)}><Folder size={18} /><span>Di chuyển</span><ChevronRight className="ml-auto" size={17} /></button>
          {moveOpen && <div className="tanooki-mobile-context-submenu"><button type="button" role="menuitem" onClick={() => run(() => onMove(note.id, null))}>Không có thư mục</button>{folders.map((folder) => <button type="button" role="menuitem" key={folder.id} onClick={() => run(() => onMove(note.id, folder.id))}>{folder.name}</button>)}</div>}
          <button type="button" role="menuitem" onClick={() => run(() => onArchive(note.id, !note.archived))}>{note.archived ? <ArchiveRestore size={18} /> : <Archive size={18} />}<span>{note.archived ? 'Bỏ lưu trữ' : 'Lưu trữ'}</span></button>
          <button type="button" role="menuitem" onClick={() => run(() => onDuplicate(note.id))}><Copy size={18} /><span>Tạo bản sao</span></button>
          <div className="tanooki-mobile-context-divider" />
          <button type="button" role="menuitem" className="is-danger" onClick={() => run(() => onTrash(note.id))}><Trash2 size={18} /><span>Chuyển vào thùng rác</span></button>
        </>;
      })() : contextTarget?.kind === 'folder' ? <>
        <button type="button" role="menuitem" onClick={() => closeContext(() => setRenameFolderTarget(contextTarget))}><Edit3 size={18} /><span>Đổi tên</span></button>
        <button type="button" role="menuitem" className="is-danger" onClick={() => { const folder = folders.find((item) => item.id === contextTarget.id); closeContext(() => { if (folder && window.confirm(`Xóa thư mục “${folder.name}”? Ghi chú trực tiếp sẽ được chuyển về Tất cả ghi chú; thư mục con sẽ được chuyển lên cấp cha.`)) onDeleteFolder(folder.id); }); }}><Trash2 size={18} /><span>Xóa thư mục</span></button>
      </> : null}
    </MobileContextPopover>
    {renameFolderTarget && <MobileFolderRenameSheet open folderName={renameFolderTarget.title} onClose={() => setRenameFolderTarget(null)} onRename={(name) => onRenameFolder(renameFolderTarget.id, name)} />}
  </div>;
}

function FolderRow({ folder, count, depth = 0, context, onClick }: { folder: FolderRecord; count: number; depth?: number; context?: string; onClick: () => void }) {
  return <button type="button" className="tanooki-mobile-home-row" data-mobile-context-kind="folder" data-mobile-context-id={folder.id} data-mobile-context-title={folder.name} data-mobile-context-detail={`${count} ghi chú`} data-folder-depth={depth} style={{ paddingLeft: `calc(var(--mobile-home-folder-row-inset, 11px) + ${depth * 16}px)` }} onClick={onClick} aria-label={context ? `${folder.name}, trong ${context}` : folder.name}>
    <span className="tanooki-mobile-home-folder-icon"><Folder size={29} fill="currentColor" aria-hidden="true" /></span>
    <span className="min-w-0 flex-1"><strong className="block truncate">{folder.name}</strong>{context && <small className="block truncate text-xs" style={{ color: 'var(--text-tertiary)' }}>{context}</small>}</span><span className="tanooki-mobile-home-count">{count}</span><ChevronRight size={23} aria-hidden="true" />
  </button>;
}

function HomeViewRow({ icon: Icon, label, count, iconClass, onClick }: { icon: LucideIcon; label: string; count?: number; iconClass: string; onClick: () => void }) {
  return <button type="button" className="tanooki-mobile-home-row" onClick={onClick}>
    <span className={`tanooki-mobile-home-view-icon ${iconClass}`}><Icon size={23} aria-hidden="true" /></span>
    <strong>{label}</strong>{count !== undefined && <span className="tanooki-mobile-home-count">{count}</span>}<ChevronRight size={23} aria-hidden="true" />
  </button>;
}

export function MobileFoldersView({ workspaceId, folders, notes, onBack, onOpenFolder, onAddFolder, onRenameFolder, onDeleteFolder }: { workspaceId: string; folders: FolderRecord[]; notes: Note[]; onBack: () => void; onOpenFolder: (id: string) => void; onAddFolder: (name: string) => void; onRenameFolder: (id: string, name: string) => void; onDeleteFolder: (id: string) => void }) {
  const [createOpen, setCreateOpen] = useState(false);
  const [contextTarget, setContextTarget] = useState<MobileContextTarget | null>(null);
  const [contextClosing, setContextClosing] = useState(false);
  const [renameFolderTarget, setRenameFolderTarget] = useState<MobileContextTarget | null>(null);
  const [editingCoverId, setEditingCoverId] = useState<string | null>(null);
  const contextCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeContext = (afterClose?: () => void) => {
    if (!contextTarget) return;
    if (contextCloseTimer.current) clearTimeout(contextCloseTimer.current);
    setContextClosing(true);
    contextCloseTimer.current = setTimeout(() => {
      setContextTarget(null);
      setContextClosing(false);
      contextCloseTimer.current = null;
      afterClose?.();
    }, 150);
  };
  const folderHierarchy = useMemo(() => getFolderHierarchy(folders), [folders]);
  const longPressHandlers = useMobileLongPress((target) => {
    if (contextCloseTimer.current) clearTimeout(contextCloseTimer.current);
    contextCloseTimer.current = null;
    setContextClosing(false);
    setContextTarget(target);
  });
  useEffect(() => () => { if (contextCloseTimer.current) clearTimeout(contextCloseTimer.current); }, []);
  return <div className="tanooki-mobile-page">
    <header className="tanooki-mobile-page-heading tanooki-mobile-folders-heading"><button type="button" className="tanooki-mobile-folders-back" aria-label="Quay lại trang chủ" onClick={onBack}><ArrowLeft size={21} aria-hidden="true" /></button><div><h1>Sổ tay</h1><p>Ghi chú được sắp xếp theo chủ đề.</p></div><button type="button" aria-label="Tạo sổ tay" onClick={() => setCreateOpen(true)}><Plus size={20} /></button></header>
      {folderHierarchy.some(({ depth }) => depth === 0) ? <div className="grid grid-cols-3 gap-3 p-3" {...longPressHandlers}>
      {folderHierarchy.filter(({ depth }) => depth === 0).map(({ folder }, index) => <NotebookCard workspaceId={workspaceId} key={`${workspaceId}:${folder.id}`} folder={folder} index={index} count={getMobileHomeFolderCount(notes, folder.id)} onClick={() => onOpenFolder(folder.id)} compact showEditButton={false} editingOverride={editingCoverId === folder.id} onEditingOverrideChange={(open) => setEditingCoverId(open ? folder.id : null)} />)}
    </div> : <p className="tanooki-mobile-empty">Chưa có sổ tay nào.</p>}
    <MobileCreateFolderSheet open={createOpen} onClose={() => setCreateOpen(false)} onCreate={onAddFolder} title="Tạo sổ tay" />
    <MobileContextPopover target={contextTarget} closing={contextClosing} onClose={() => closeContext()} labelledBy="mobile-folders-context-menu">
      {contextTarget?.kind === 'folder' && <>
        <button type="button" role="menuitem" onClick={() => closeContext(() => setEditingCoverId(contextTarget.id))}><Edit3 size={18} /><span>Chỉnh sửa bìa</span></button>
        <button type="button" role="menuitem" onClick={() => closeContext(() => setRenameFolderTarget(contextTarget))}><Edit3 size={18} /><span>Đổi tên</span></button>
        <button type="button" role="menuitem" className="is-danger" onClick={() => { const folder = folders.find((item) => item.id === contextTarget.id); closeContext(() => { if (folder && window.confirm(`Xóa thư mục “${folder.name}”? Ghi chú trực tiếp sẽ được chuyển về Tất cả ghi chú; thư mục con sẽ được chuyển lên cấp cha.`)) onDeleteFolder(folder.id); }); }}><Trash2 size={18} /><span>Xóa thư mục</span></button>
      </>}
    </MobileContextPopover>
    {renameFolderTarget && <MobileFolderRenameSheet open folderName={renameFolderTarget.title} onClose={() => setRenameFolderTarget(null)} onRename={(name) => onRenameFolder(renameFolderTarget.id, name)} />}
  </div>;
}

const stickerChoices = ['⭐','🌙','🍁','🌸','🐾','🎨','📚','❤️'];
type CoverSticker = { id: string; symbol: string; x: number; y: number; rotation: number; size: number };
const notebookColors = ['#925044', '#526b58', '#59647c', '#806344', '#744e78', '#356d72', '#a86b36', '#454545'];
export function NotebookCard({ workspaceId, folder, index, count, onClick, compact = false, showEditButton = true, editingOverride, onEditingOverrideChange }: { workspaceId: string; folder: FolderRecord; index: number; count: number; onClick: () => void; compact?: boolean; showEditButton?: boolean; editingOverride?: boolean; onEditingOverrideChange?: (open: boolean) => void }) {
  const storageKey = 'tanooki:notebook-cover:' + encodeURIComponent(workspaceId) + ':' + encodeURIComponent(folder.id);
  const [color, setColor] = useState(() => { try { const saved = localStorage.getItem(storageKey); return saved && notebookColors.includes(saved) ? saved : notebookColors[index % 4]; } catch { return notebookColors[index % 4]; } });
  const readCover = (suffix: string) => { try { return localStorage.getItem(storageKey + suffix) || ''; } catch { return ''; } };
  const [coverTitle, setCoverTitle] = useState(() => readCover(':title'));
  const [coverImage, setCoverImage] = useState(() => readCover(':image'));
  const [stickers, setStickers] = useState<CoverSticker[]>(() => {
    try { const value = JSON.parse(readCover(':stickers') || '[]'); return Array.isArray(value) ? value.filter((v: CoverSticker) => v && stickerChoices.includes(v.symbol) && typeof v.id === 'string' && [v.x,v.y,v.rotation,v.size].every(Number.isFinite)).slice(0,12) : []; } catch { return []; }
  });
  const [selected, setSelected] = useState<string | null>(null);
  const saveStickers = (next: CoverSticker[]) => { try { localStorage.setItem(storageKey + ':stickers', JSON.stringify(next)); setStickers(next); setError(false); } catch { setError(true); } };
  const updateSticker = (id: string, patch: Partial<CoverSticker>) => saveStickers(stickers.map(item => item.id === id ? { ...item, ...patch } : item));
  const activeSticker = stickers.find(item => item.id === selected);
  const dragRef = useRef<{ id: string; bounds: DOMRect; x: number; y: number } | null>(null);
  const [dragPreview, setDragPreview] = useState<{ id: string; x: number; y: number } | null>(null);
  const previewStickers = stickers.map(item => dragPreview?.id === item.id ? { ...item, x: dragPreview.x, y: dragPreview.y } : item);
  const [internalEditing, setInternalEditing] = useState(false);
  const [editorTab, setEditorTab] = useState<'cover' | 'stickers'>('cover');
  const editorSheetRef = useRef<HTMLElement | null>(null);
  const editing = editingOverride ?? internalEditing;
  const changeEditing = (open: boolean) => {
    if (editingOverride === undefined) setInternalEditing(open);
    if (open) setEditorTab('cover');
    else { setSelected(null); setDragPreview(null); dragRef.current = null; }
    onEditingOverrideChange?.(open);
  };
  useEffect(() => {
    if (!editing) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    editorSheetRef.current?.querySelector<HTMLButtonElement>('[data-cover-editor-close]')?.focus();
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (editingOverride === undefined) setInternalEditing(false);
        onEditingOverrideChange?.(false);
        setSelected(null); setDragPreview(null); dragRef.current = null;
      } else if (event.key === 'Tab' && editorSheetRef.current) {
        const focusable = Array.from(editorSheetRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), summary')).filter(node => node.getClientRects().length > 0);
        if (!focusable.length) return;
        if (event.shiftKey && document.activeElement === focusable[0]) {
          event.preventDefault(); focusable[focusable.length - 1].focus();
        } else if (!event.shiftKey && document.activeElement === focusable[focusable.length - 1]) {
          event.preventDefault(); focusable[0].focus();
        }
      }
    };
    document.addEventListener('keydown', onKeydown);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKeydown); previousFocus?.focus(); };
  }, [editing, editingOverride, onEditingOverrideChange]);
  const [error, setError] = useState(false);
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudError, setCloudError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [writeRetry, setWriteRetry] = useState(0);
  const guest = workspaceId === 'tanooki-guest';
  useEffect(() => {
    if (guest) return;
    let cancelled = false;
    setCloudReady(false);
    setCloudError(false);
    void (async () => {
      try {
        const { data, error } = await supabase.from('notebook_covers').select('color,title,image,stickers').eq('user_id', workspaceId).eq('folder_id', folder.id).maybeSingle();
        if (cancelled) return;
        if (error) throw error;
        if (data) {
          setColor(data.color); setCoverTitle(data.title); setCoverImage(data.image);
          setStickers(Array.isArray(data.stickers) ? data.stickers : []);
          try { localStorage.setItem(storageKey,data.color); localStorage.setItem(storageKey+':title',data.title); localStorage.setItem(storageKey+':image',data.image); localStorage.setItem(storageKey+':stickers',JSON.stringify(data.stickers)); } catch { setError(true); }
        }
        setCloudReady(true);
      } catch { if (!cancelled) setCloudError(true); }
    })();
    return () => { cancelled = true; };
  }, [guest, workspaceId, folder.id, storageKey, retry]);
  const cloudQueue = useRef<Promise<void>>(Promise.resolve());
  const lastCloudPayload = useRef('');
  useEffect(() => {
    if (guest || !cloudReady) return;
    const payload = { user_id: workspaceId, folder_id: folder.id, color, title: coverTitle, image: coverImage, stickers, updated_at: new Date().toISOString() };
    const signature = JSON.stringify([color,coverTitle,coverImage,stickers]);
    if (signature === lastCloudPayload.current) return;
    const timer = window.setTimeout(() => {
      cloudQueue.current = cloudQueue.current.catch(() => {}).then(async () => {
        try {
          const { error } = await supabase.from('notebook_covers').upsert(payload, { onConflict: 'user_id,folder_id' });
          if (error) throw error;
          lastCloudPayload.current = signature; setCloudError(false);
        } catch { setCloudError(true); }
      });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [guest, cloudReady, workspaceId, folder.id, color, coverTitle, coverImage, stickers, writeRetry]);
  return <>
    <div className={`min-w-0 flex flex-col gap-2${compact ? ' tanooki-mobile-notebook-card is-compact' : ''}`}>
    <button type="button" className="min-w-0 flex flex-col gap-2 text-left rounded-lg" data-mobile-context-kind="folder" data-mobile-context-id={folder.id} data-mobile-context-title={folder.name} data-mobile-context-detail={`${count} ghi chú`} onClick={onClick} aria-label={folder.name}>
      <span className={`relative flex w-full aspect-[3/4] items-center justify-center overflow-hidden rounded-r-lg rounded-l-sm shadow-md ${compact ? 'p-2' : 'p-5'}`} style={{ backgroundColor: color, backgroundImage: coverImage ? 'url(' + coverImage + ')' : undefined, backgroundSize: 'cover', backgroundPosition: 'center', color: '#fff8ed', borderLeft: compact ? '6px solid rgba(0,0,0,.18)' : '9px solid rgba(0,0,0,.18)' }}><span className={`w-full border border-white/40 rounded text-center break-words line-clamp-4 ${compact ? 'p-1' : 'p-3'}`} style={{ backgroundColor: coverImage ? "rgba(0,0,0,.55)" : undefined }}>{coverTitle || folder.name}</span>{stickers.map(item => <span key={item.id} aria-hidden="true" className="absolute pointer-events-none" style={{ left: item.x + "%", top: item.y + "%", fontSize: item.size, transform: "translate(-50%, -50%) rotate(" + item.rotation + "deg)" }}>{item.symbol}</span>)}</span>
      <strong className="truncate w-full">{folder.name}</strong><small style={{ color: 'var(--text-secondary)' }}>{count} ghi chú</small>
    </button>
    {showEditButton && <button type="button" className="tanooki-notebook-edit-trigger" disabled={!guest && !cloudReady} aria-expanded={editing} onClick={() => changeEditing(!editing)}><Edit3 size={14} aria-hidden="true" /> Chỉnh sửa bìa</button>}
    </div>
    {editing && typeof document !== 'undefined' && createPortal(
      <div className="tanooki-notebook-editor-overlay">
        <section ref={editorSheetRef} className="tanooki-notebook-editor-sheet" role="dialog" aria-modal="true" aria-label="Chỉnh sửa bìa sổ tay">
          <header className="tanooki-notebook-editor-header">
            <div><strong>Chỉnh sửa bìa</strong><small>{folder.name}</small></div>
            <button type="button" data-cover-editor-close className="tanooki-notebook-editor-close" aria-label="Đóng chỉnh sửa bìa" onClick={() => changeEditing(false)}><X size={22} /></button>
          </header>
          <div className="tanooki-notebook-editor-tabs" role="tablist" aria-label="Công cụ chỉnh sửa">
            <button type="button" role="tab" aria-selected={editorTab === 'cover'} className={editorTab === 'cover' ? 'is-active' : ''} onClick={() => setEditorTab('cover')}><Palette size={18} /> Bìa</button>
            <button type="button" role="tab" aria-selected={editorTab === 'stickers'} className={editorTab === 'stickers' ? 'is-active' : ''} onClick={() => setEditorTab('stickers')}><Sparkles size={18} /> Sticker</button>
          </div>
          <div className="tanooki-notebook-editor-body">
            {!guest && !cloudReady ? <p className="tanooki-notebook-editor-loading" role="status">{cloudError ? 'Chưa tải được bìa. Hãy thử lại.' : 'Đang tải bìa sổ tay…'}</p> : editorTab === 'cover' ? (
              <div className="tanooki-notebook-editor-cover-tab" role="tabpanel">
                <div className="tanooki-notebook-editor-preview-wrap">
                  <div className="tanooki-notebook-editor-preview" style={{ backgroundColor: color, backgroundImage: coverImage ? 'url(' + coverImage + ')' : undefined, backgroundSize: 'cover', backgroundPosition: 'center' }}>
                    <span style={{ backgroundColor: coverImage ? 'rgba(0,0,0,.55)' : undefined }}>{coverTitle || folder.name}</span>
                    {stickers.map(item => <span key={item.id} aria-hidden="true" className="absolute pointer-events-none" style={{ left: item.x + '%', top: item.y + '%', fontSize: item.size, transform: 'translate(-50%, -50%) rotate(' + item.rotation + 'deg)' }}>{item.symbol}</span>)}
                  </div>
                  <small>Xem trước bìa</small>
                </div>
                <div className="tanooki-notebook-editor-compact-form">
                  <span className="tanooki-notebook-editor-label">Màu bìa</span>

    <div className="tanooki-notebook-editor-colors">{notebookColors.map(value => <button type="button" key={value} aria-label={'Màu ' + value} aria-pressed={color === value} className="rounded-full h-9 border" style={{ backgroundColor: value, outline: color === value ? '2px solid currentColor' : undefined }} onClick={() => { try { localStorage.setItem(storageKey, value); setColor(value); setError(false); } catch { setError(true); } }} />)}</div>
    <div className="tanooki-notebook-editor-cover-fields">
      <label className="text-xs">Tiêu đề bìa<input className="w-full border rounded p-2 bg-transparent" maxLength={80} value={coverTitle} placeholder={folder.name} onChange={event => { const value = event.target.value; try { localStorage.setItem(storageKey + ':title', value); setCoverTitle(value); setError(false); } catch { setError(true); } }} /></label>
      <label className="text-xs">Ảnh bìa<input className="w-full text-xs" type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { const file = event.target.files?.[0]; if (!file) return; if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 500000) { setError(true); return; } const reader = new FileReader(); reader.onerror = () => setError(true); reader.onload = () => { if (typeof reader.result !== 'string') return; try { localStorage.setItem(storageKey + ':image', reader.result); setCoverImage(reader.result); setError(false); } catch { setError(true); } }; reader.readAsDataURL(file); }} /></label>
      <small>PNG, JPG, WebP · tối đa 500 KB</small>
      {coverImage && <button type="button" className="text-xs text-left" onClick={() => { try { localStorage.removeItem(storageKey + ':image'); setCoverImage(''); setError(false); } catch { setError(true); } }}>Xóa ảnh bìa</button>}
    </div>
                  <span className="tanooki-notebook-editor-note">Các thay đổi được lưu tự động. Tên thư mục không thay đổi khi sửa tiêu đề bìa.</span>

                </div>
              </div>
            ) : (
              <div className="tanooki-notebook-editor-sticker-tab" role="tabpanel">

    <div className="tanooki-notebook-editor-sticker-fields">
      <span className="text-xs font-semibold">Sticker</span>
      <div className="tanooki-notebook-editor-sticker-preview relative w-full aspect-[3/4] overflow-hidden rounded-lg" style={{ backgroundColor: color, backgroundImage: coverImage ? 'url(' + coverImage + ')' : undefined, backgroundSize: 'cover', backgroundPosition: 'center' }}>
        <span className="absolute inset-0 flex items-center justify-center text-center p-4 pointer-events-none" style={{color:'#fff8ed'}}>{coverTitle || folder.name}</span>
        {previewStickers.map(item => <button type="button" key={item.id} aria-label={'Di chuyển sticker ' + item.symbol} aria-pressed={selected === item.id} className="absolute cursor-move" style={{touchAction:'none',left:item.x+'%',top:item.y+'%',fontSize:item.size,transform:'translate(-50%, -50%) rotate('+item.rotation+'deg)',outline:selected===item.id?'1px dashed white':undefined}}
          onPointerDown={event => { if (event.button !== 0) return; const bounds=event.currentTarget.parentElement?.getBoundingClientRect(); if (!bounds || !bounds.width || !bounds.height) return; event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); setSelected(item.id); dragRef.current={id:item.id,bounds,x:item.x,y:item.y}; }}
          onPointerMove={event => { const drag=dragRef.current; if (!drag || drag.id!==item.id) return; drag.x=Math.max(10,Math.min(90,(event.clientX-drag.bounds.left)/drag.bounds.width*100)); drag.y=Math.max(10,Math.min(90,(event.clientY-drag.bounds.top)/drag.bounds.height*100)); setDragPreview({id:item.id,x:drag.x,y:drag.y}); }}
          onPointerUp={() => { const drag=dragRef.current; if (drag?.id===item.id) { updateSticker(item.id,{x:drag.x,y:drag.y}); dragRef.current=null; setDragPreview(null); } }}
          onPointerCancel={() => { dragRef.current=null; setDragPreview(null); }}
          onClick={() => setSelected(item.id)}>{item.symbol}</button>)}
      </div>
      <small>Kéo sticker trên bìa để di chuyển.</small>
      <div className="grid grid-cols-4 gap-1">{stickerChoices.map(symbol => <button type="button" key={symbol} disabled={stickers.length >= 12} aria-label={'Thêm sticker ' + symbol} className="border rounded p-2" onClick={() => { const id = crypto.randomUUID(); saveStickers([...stickers, { id, symbol, x: 50, y: 25, rotation: 0, size: 28 }]); setSelected(id); }}>{symbol}</button>)}</div>
      <div className="flex flex-wrap gap-1">{stickers.map(item => <button type="button" key={item.id} aria-pressed={selected === item.id} className="border rounded p-2" onClick={() => setSelected(item.id)}>{item.symbol}</button>)}</div>
      {activeSticker && <div className="flex flex-col gap-1">
        {([{ key: 'size', label: 'Kích thước', min: 16, max: 56 }, { key: 'rotation', label: 'Xoay', min: -180, max: 180 }] as const).map(control => <label key={control.key} className="text-xs">{control.label}<input className="w-full" type="range" min={control.min} max={control.max} value={activeSticker[control.key]} onChange={event => updateSticker(activeSticker.id, { [control.key]: Number(event.target.value) })} /></label>)}
        <details className="tanooki-notebook-editor-advanced">
          <summary>Vị trí chính xác (tùy chọn)</summary>
          {([{ key: 'x', label: 'Ngang' }, { key: 'y', label: 'Dọc' }] as const).map(control => <label key={control.key} className="text-xs">{control.label}<input className="w-full" type="range" min={10} max={90} value={activeSticker[control.key]} onChange={event => updateSticker(activeSticker.id, { [control.key]: Number(event.target.value) })} /></label>)}
        </details>
        <button type="button" className="text-xs text-left" onClick={() => { saveStickers(stickers.filter(item => item.id !== activeSticker.id)); setSelected(null); }}>Xóa sticker</button>
      </div>}
    </div>
              </div>
            )}
            {cloudError && <p role="alert" className="tanooki-notebook-editor-error">Chưa đồng bộ bìa. <button type="button" onClick={() => { if (cloudReady) { lastCloudPayload.current = ''; setWriteRetry(v => v+1); } else setRetry(v => v+1); }}>Thử lại</button></p>}
            {error && <p role="alert" className="tanooki-notebook-editor-error">Không thể lưu bìa. Kiểm tra định dạng, kích thước ảnh hoặc dung lượng thiết bị.</p>}
          </div>
          <footer className="tanooki-notebook-editor-footer">
            <span role="status">{guest ? 'Lưu trên thiết bị' : cloudError ? 'Đang chờ đồng bộ' : !cloudReady ? 'Đang tải bìa' : 'Tự động lưu'}</span>
            <button type="button" onClick={() => changeEditing(false)}><Check size={18} aria-hidden="true" /> Xong</button>
          </footer>
        </section>
      </div>,
      document.body
    )}
  </>;
}
