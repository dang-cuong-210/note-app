import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const code = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('Cover editor uses a portal instead of expanding one notebook inside mobile three-column grid', async () => {
  const [home, css] = await Promise.all([code('../src/components/MobileHome.tsx'), code('../src/index.css')]);
  assert.match(home, /grid grid-cols-3 gap-3 p-3/);
  assert.match(home, /showEditButton=\{false\}/);
  assert.match(home, /editingOverride=\{editingCoverId === folder\.id\}/);
  assert.match(home, /createPortal\(/);
  assert.match(home, /<\/div>\s*\{editing && typeof document !== 'undefined' && createPortal\(/);
  assert.match(home, /document\.body\s*\)/);
  assert.match(css, /\.tanooki-notebook-editor-overlay\s*\{/);
  assert.match(css, /\.tanooki-notebook-editor-overlay\s*\{[^}]*position: fixed/);
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*?\.tanooki-notebook-editor-sheet\s*\{[^}]*height: 100dvh/);
});

test('Sheet has two discoverable tabs, live preview, close and Done controls', async () => {
  const home = await code('../src/components/MobileHome.tsx');
  assert.match(home, /role="dialog" aria-modal="true"/);
  assert.match(home, /role="tablist" aria-label="Công cụ chỉnh sửa"/);
  assert.match(home, /aria-selected=\{editorTab === 'cover'\}/);
  assert.match(home, /aria-selected=\{editorTab === 'stickers'\}/);
  assert.match(home, /Chỉnh sửa bìa/);
  assert.match(home, /className="tanooki-notebook-editor-preview"/);
  assert.match(home, /<Check size=\{18\} aria-hidden="true" \/> Xong/);
  assert.match(home, /data-cover-editor-close/);
  assert.match(home, /event\.key === 'Escape'/);
  assert.match(home, /document\.body\.style\.overflow = 'hidden'/);
  assert.match(home, /previousFocus\?\.focus\(\)/);
  assert.match(home, /querySelectorAll<HTMLElement>\('button:not\(\[disabled\]\), input:not\(\[disabled\]\), summary'\)/);
});

test('Editor preserves original cover features, storage and sync semantics', async () => {
  const home = await code('../src/components/MobileHome.tsx');
  assert.match(home, /notebookColors\.map\(value/);
  assert.match(home, /storageKey \+ ':title'/);
  assert.match(home, /storageKey \+ ':image'/);
  assert.match(home, /image\/png','image\/jpeg','image\/webp/);
  assert.match(home, /file\.size > 500000/);
  assert.match(home, /stickerChoices\.map\(symbol/);
  assert.match(home, /stickers\.length >= 12/);
  assert.match(home, /updateSticker\(item\.id,\{x:drag\.x,y:drag\.y\}\)/);
  assert.match(home, /updateSticker\(activeSticker\.id/);
  assert.match(home, /<details className="tanooki-notebook-editor-advanced">/);
  assert.match(home, /setEditorTab\('cover'\)/);
  assert.match(home, /cloudQueue\.current/);
  assert.match(home, /supabase\.from\('notebook_covers'\)\.upsert\(payload/);
  assert.match(home, /user_id: workspaceId, folder_id: folder\.id/);
  assert.match(home, /const guest = workspaceId === 'tanooki-guest'/);
});

test('Notebook rename/delete actions and mobile three-column navigation remain unchanged', async () => {
  const home = await code('../src/components/MobileHome.tsx');
  assert.match(home, /onClick=\{\(\) => closeContext\(\(\) => setEditingCoverId\(contextTarget\.id\)\)\}/);
  assert.match(home, /<MobileFolderRenameSheet open folderName=\{renameFolderTarget\.title\}/);
  assert.match(home, /onDeleteFolder\(folder\.id\)/);
  assert.match(home, /<MobileCreateFolderSheet open=\{createOpen\}/);
  assert.match(home, /onOpenFolder\(folder\.id\)/);
  assert.match(home, /compact showEditButton=\{false\}/);
});
