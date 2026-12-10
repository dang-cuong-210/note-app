import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('Mobile Home exposes an accessible Settings shortcut through existing navigation', async () => {
  const [home, css] = await Promise.all([
    source('../src/components/MobileHome.tsx'),
    source('../src/index.css'),
  ]);
  assert.match(home, /aria-label="Mở cài đặt"/);
  assert.match(home, /onClick=\{\(\) => onOpenView\(\{ kind: 'settings' \}\)\}/);
  assert.match(css, /\.tanooki-mobile-home-settings \{[^}]*min-width: 44px; min-height: 44px/);
});

test('Settings uses existing local theme, text size, sort and JSON backup controls', async () => {
  const settings = await source('../src/components/SettingsView.tsx');
  assert.match(settings, /onUpdateSettings\(\{ theme: 'system' \}\)/);
  assert.match(settings, /onUpdateSettings\(\{ fontSize: size \}\)/);
  assert.match(settings, /onUpdateSettings\(\{ sortBy:/);
  assert.match(settings, /handleExport/);
  assert.match(settings, /handleImport/);
  assert.match(settings, /Không bao gồm thói quen \(Habit Tracker\), tệp đính kèm, ảnh hoặc video/);
});

test('Settings wires account, sync state, and a safe sign-out warning', async () => {
  const [settings, app] = await Promise.all([
    source('../src/components/SettingsView.tsx'),
    source('../src/App.tsx'),
  ]);
  assert.match(app, /userEmail=\{user\?\.email \?\? null\}/);
  assert.match(app, /onSyncNow=\{data\.flushAll\}/);
  assert.match(app, /onSignOut=\{signOut\}/);
  assert.match(settings, /const pendingNotes = notes\.filter\(\(note\) => note\.syncPending\)\.length/);
  assert.match(settings, /if \(window\.confirm\(warning\)\) void onSignOut\(\)/);
  assert.match(settings, /disabled=\{!online \|\| syncRequested \|\| syncing\}/);
  assert.match(settings, /Habit Tracker đồng bộ trực tiếp khi có mạng/);
});
