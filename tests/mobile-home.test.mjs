import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { getMobileHomeCounts, getMobileHomeFolderCount, getMatchingMobileHomeFolders } from '../src/lib/mobileHome.js';
import { getMobileFolderState, shouldShowMobileBottomNav } from '../src/lib/mobileNavigation.js';
import { getFolderHierarchy } from '../src/lib/folderHierarchy.js';

const note = (id, fields = {}) => ({ id, title: id, content: '', folderId: null, archived: false, trashed: false, ...fields });
const folders = [
  { id: 'f1', name: 'Ghi chú cá nhân', parentId: null, createdAt: 1 },
  { id: 'f2', name: 'Japanese', parentId: null, createdAt: 2 },
];

test('mobile Home renders the branded search and notebook landing structure', async () => {
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  assert.match(home, /<TanookiMark\s*\/>/);
  assert.match(home, /Tìm kiếm ghi chú, thư mục\.\.\./);
  assert.match(home, /Tất cả ghi chú/);
  assert.match(home, /label="Thói quen"[^\n]*onClick=\{\(\) => onOpenView\(\{ kind: 'habits' \}\)\}/);
  assert.match(home, /icon=\{CalendarCheck\}/);
  assert.match(home, /<HomeViewRow icon=\{Folder\} label="Sổ tay" count=\{folders\.length\} iconClass="is-folder" onClick=\{onOpenFolders\}/);
  assert.doesNotMatch(home.slice(0, home.indexOf('export function MobileFoldersView')), /<NotebookCard/);
  assert.match(home, /Lưu trữ/);
  assert.match(home, /Đã xóa gần đây/);
});

test('mobile Home brand is an accessible reload button with a subtle pressed state', async () => {
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(home, /<button type="button" className="tanooki-mobile-home-brand" onClick=\{\(\) => window\.location\.reload\(\)\} aria-label="Tải lại Tanooki"[^>]*><TanookiMark \/><span>Tanooki<\/span><\/button>/);
  assert.match(css, /\.tanooki-mobile-home-brand \{[^}]*cursor: pointer/);
  assert.match(css, /\.tanooki-mobile-home-brand:active \{[^}]*transform: scale\(/);
});

test('mobile Home keeps the header fixed and notebook navigation reachable in its scrollable content', async () => {
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  const headerAt = home.indexOf('<header className="tanooki-mobile-home-header">');
  const scrollAt = home.indexOf('<div className="tanooki-mobile-home-scroll">');
  const notebooksAt = home.indexOf('label="Sổ tay"');
  assert.ok(headerAt >= 0 && scrollAt > headerAt && notebooksAt > scrollAt);
  assert.doesNotMatch(home, /<footer className="tanooki-mobile-home-actions">/);
  assert.doesNotMatch(home.slice(headerAt, scrollAt), /tanooki-mobile-home-scroll/);
});

test('mobile app shell locks the document while Home content alone may scroll on overflow', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(app, /className="tanooki-app-shell h-screen/);
  assert.match(css, /html:has\(\.tanooki-app-shell\), body:has\(\.tanooki-app-shell\), #root:has\(\.tanooki-app-shell\) \{[^}]*overflow: hidden[^}]*overscroll-behavior: none/);
  assert.match(css, /\.tanooki-app-shell \{[^}]*height: 100vh; height: 100dvh[^}]*overflow: hidden/);
  assert.match(css, /\.tanooki-mobile-home \{[^}]*height: 100%[^}]*overflow: hidden/);
  assert.match(css, /\.tanooki-mobile-home-scroll \{[^}]*overflow-y: auto[^}]*overscroll-behavior-y: contain[^}]*-webkit-overflow-scrolling: touch/);
});

test('mobile viewport and folder page hide scrollbar chrome without disabling scrolling', async () => {
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(max-width: 1023px\) \{[\s\S]*?html, body \{ scrollbar-width: none; -ms-overflow-style: none; \}/);
  assert.match(css, /html::-webkit-scrollbar, body::-webkit-scrollbar \{ display: none; \}/);
  assert.match(css, /\.tanooki-mobile-page \{ scrollbar-width: none; -ms-overflow-style: none; \}/);
  assert.match(css, /\.tanooki-mobile-page \{[^}]*overflow-y: auto/);
  assert.match(css, /\.tanooki-mobile-home-scroll \{[^}]*overflow-y: auto/);
  assert.match(css, /\.tanooki-mobile-home-scroll::-webkit-scrollbar \{ display: none; \}/);
  assert.match(css, /\.tanooki-mobile-all-notes-scroll \{[^}]*overflow-y: auto[^}]*scrollbar-width: none/);
  assert.match(css, /\.tanooki-mobile-workspace-scroll \{[^}]*overflow-y: auto[^}]*scrollbar-width: none/);
  assert.match(css, /\.tanooki-mobile-trash-scroll \{[^}]*overflow-y: auto[^}]*scrollbar-width: none/);
});

test('the old bottom navigation is hidden while the new mobile Home is open', () => {
  assert.equal(shouldShowMobileBottomNav(false, null, { kind: 'home' }), false);
  assert.equal(shouldShowMobileBottomNav(false, null, { kind: 'all' }), true);
});

test('returning to mobile Home clears the prior search query', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /const openMobileHome = \(\) => \{[\s\S]*?setView\(\{ kind: 'home' \}\);\s*setSearchQuery\(''\);/);
});

test('All Notes count excludes archived and trashed notes, matching the existing active view', () => {
  const counts = getMobileHomeCounts([note('active'), note('archive', { archived: true }), note('trash', { trashed: true })]);
  assert.deepEqual(counts, { active: 1, archived: 1, trashed: 1 });
});

test('mobile Home opens the existing folders destination and its three-column notebook grid shows roots only', async () => {
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(home, /<HomeViewRow icon=\{Folder\} label="Sổ tay" count=\{folders\.length\} iconClass="is-folder" onClick=\{onOpenFolders\}/);
  assert.match(app, /onOpenFolders=\{openMobileFolders\}/);
  assert.match(app, /const openMobileFolders = \(\) => \{\s*setMobileDestination\('folders'\);\s*setSelectedNoteId\(null\);/);
  assert.match(home, /grid grid-cols-3 gap-3 p-3/);
  assert.match(home, /folderHierarchy\.filter\(\(\{ depth \}\) => depth === 0\)\.map\(\(\{ folder \}, index\) => <NotebookCard/);
  assert.deepEqual(folders.map(({ id }) => id), ['f1', 'f2']);
  const nestedFolders = [...folders, { id: 'f3', name: 'Con', parentId: 'f1', createdAt: 3 }];
  const hierarchy = getFolderHierarchy(nestedFolders);
  assert.deepEqual(hierarchy.map(({ folder }) => folder.id), ['f1', 'f3', 'f2']);
  assert.deepEqual(hierarchy.filter(({ depth }) => depth === 0).map(({ folder }) => folder.id), ['f1', 'f2']);
});

test('folder note counts include direct active notes only', () => {
  const notes = [note('direct', { folderId: 'f1' }), note('other', { folderId: 'f2' }), note('archived', { folderId: 'f1', archived: true }), note('trashed', { folderId: 'f1', trashed: true })];
  assert.equal(getMobileHomeFolderCount(notes, 'f1'), 1);
});

test('All Notes card invokes the existing all-notes view callback', async () => {
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  assert.match(home, /onClick=\{\(\) => onOpenView\(\{ kind: 'all' \}\)\}/);
});

test('tapping a folder keeps its id and opens the existing folder view', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.deepEqual(getMobileFolderState('f1'), { destination: 'search', view: { kind: 'folder', id: 'f1' }, selectedNoteId: null });
  assert.match(app, /onOpenFolder=\{openMobileFolderFromOverview\}/);
});

test('Archive row opens the existing archived view', async () => {
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  assert.match(home, /label="Lưu trữ"[\s\S]*?onOpenView\(\{ kind: 'archived' \}\)/);
});

test('Recently Deleted row opens the existing trash view', async () => {
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  assert.match(home, /label="Đã xóa gần đây"[\s\S]*?onOpenView\(\{ kind: 'trash' \}\)/);
});

test('Mobile Folders back and create controls use existing home navigation and addFolder sheet', async () => {
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(home, /aria-label="Quay lại trang chủ" onClick=\{onBack\}/);
  assert.match(app, /<MobileFoldersView[\s\S]*?onBack=\{openMobileHome\}/);
  assert.match(home, /aria-label="Tạo sổ tay" onClick=\{\(\) => setCreateOpen\(true\)\}/);
  assert.match(home, /<MobileCreateFolderSheet open=\{createOpen\} onClose=\{\(\) => setCreateOpen\(false\)\} onCreate=\{onAddFolder\}/);
  assert.match(app, /onAddFolder=\{data\.addFolder\}/);
});

test('Mobile Folders opens cover editing from long-press while desktop keeps its existing editor affordance', async () => {
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  const dashboard = await readFile(new URL('../src/components/TanookiDashboard.tsx', import.meta.url), 'utf8');
  assert.match(home, /role="menuitem" onClick=\{\(\) => closeContext\(\(\) => setEditingCoverId\(contextTarget\.id\)\)\}><Edit3 size=\{18\} \/><span>Chỉnh sửa bìa<\/span>/);
  assert.match(home, /editingOverride=\{editingCoverId === folder\.id\}/);
  assert.match(home, /showEditButton=\{false\}/);
  assert.match(home, /Đóng chỉnh sửa bìa/);
  assert.match(home, /supabase\.from\('notebook_covers'\)\.upsert/);
  assert.match(home, /if \(guest \|\| !cloudReady\) return/);
  assert.match(dashboard, /<NotebookCard[\s\S]*?onClick=\{\(\) => onViewChange\(\{ kind: 'folder', id: folder\.id \}\)\}/);
});

test('Create New uses the existing immediate note-creation flow', async () => {
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(home, /tanooki-mobile-home-action is-new/);
  assert.match(app, /const createMobileNote = \(\) => \{[\s\S]*?const note = registerNewDraft\(data\.addNote\(null\)\);/);
  assert.match(app, /onNew=\{createMobileNote\}/);
});

test('desktop Dashboard remains on its existing separate rendering branch', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /const showHome = view\.kind === 'home' && isDesktop/);
  assert.match(app, /showHabits && user \? \([\s\S]*?showHome \? \([\s\S]*?<TanookiDashboard/);
  assert.match(app, /\) : showMobileHome \? \([\s\S]*?<MobileHome/);
});

test('the Home layout constrains widths and truncates long folder names on 390px screens', async () => {
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(css, /\.tanooki-mobile-home \{[^}]*width: 100%[^}]*min-width: 0/);
  assert.match(css, /\.tanooki-mobile-home-row \{[^}]*width: 100%[^}]*min-width: 0/);
  assert.match(css, /\.tanooki-mobile-home-row strong \{[^}]*overflow: hidden[^}]*text-overflow: ellipsis[^}]*white-space: nowrap/);
});

test('360px layout keeps counts and chevrons flex-fixed and reduces row gaps', async () => {
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  assert.match(css, /\.tanooki-mobile-home \{ padding-inline: 13px; \}/);
  assert.match(css, /\.tanooki-mobile-home-count \{ flex: none/);
  assert.match(css, /\.tanooki-mobile-home-row > svg:last-child \{ flex: none/);
});

test('Home search keeps the existing live note search and adds local folder-name matches', async () => {
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  const matches = getMatchingMobileHomeFolders(folders, ' GHI chú ');
  assert.deepEqual(matches.map(({ id }) => id), ['f1']);
  assert.match(home, /<LiveSearchResults notes=\{activeNotes\} query=\{searchQuery\}/);
  assert.match(home, /getMatchingMobileHomeFolders\(folders, searchQuery\)/);
});

test('search submit still routes to the existing note list, and the mobile Home does not mount its old tab bar', async () => {
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const home = await readFile(new URL('../src/components/MobileHome.tsx', import.meta.url), 'utf8');
  assert.match(app, /onSearchSubmit=\{handleSearchSubmit\}/);
  assert.match(app, /\{showMobileBottomNav && \(/);
  assert.doesNotMatch(home, /MobileBottomNav/);
});
