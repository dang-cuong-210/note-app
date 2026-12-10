import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const path = (value) => fileURLToPath(new URL(value, import.meta.url));
const server = await createServer({
  configFile: false, logLevel: 'error', plugins: [
    react(),
    {
      name: 'guest-mode-test-entry',
      configureServer(server) {
        server.middlewares.use(async (request, response, next) => {
          if (request.url !== '/') return next();
          response.setHeader('Content-Type', 'text/html');
          response.end(await server.transformIndexHtml('/', '<!doctype html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/browser/guestMode.fixture.mjs"></script></body>'));
        });
      },
    },
  ],
  resolve: { alias: [
    { find: '@/lib/supabase', replacement: path('./browser/noteSyncRecovery.mock.mjs') },
    { find: '@', replacement: path('../src') },
  ] },
  server: { host: '127.0.0.1', port: 0 },
});
await server.listen();
const url = server.resolvedUrls.local[0];
let browser;

const guestButton = (page) => page.locator('.tanooki-guest-bar').getByRole('button', { name: 'Đăng nhập / Đăng ký' });
const sidebar = (page) => page.locator('.tanooki-desktop-sidebar');
const title = (page) => page.getByRole('textbox', { name: 'Tiêu đề ghi chú' });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const snapshot = (page) => page.evaluate(() => window.guestTest.loadGuestSnapshot());
async function waitForSnapshot(page, predicate) {
  const deadline = Date.now() + 7000;
  do {
    if (predicate(await snapshot(page))) return;
    await delay(50);
  } while (Date.now() < deadline);
  assert.fail('The expected guest workspace changes were not persisted');
}
const waitNote = (page, name) => waitForSnapshot(page, data => data.notes.some(note => note.title === name));

try {
  browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
  page.on('dialog', dialog => dialog.accept());
  await page.goto(url);
  await guestButton(page).waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);

  await button(page, 'Thêm thư mục gốc').click();
  await page.getByRole('textbox', { name: 'Tên thư mục mới' }).fill('Guest folder');
  await page.getByRole('textbox', { name: 'Tên thư mục mới' }).press('Enter');
  await sidebar(page).getByRole('button', { name: /^Guest folder/ }).click();
  await page.keyboard.press('Control+n');
  await title(page).fill('Guest note');
  await page.locator('[contenteditable="true"]').first().fill('Guest body #guest');
  await waitNote(page, 'Guest note');
  await waitForSnapshot(page, data => data.notes[0]?.content.includes('Guest body #guest'));
  const initial = await snapshot(page);
  assert.equal(initial.notes[0].folderId, initial.folders[0].id);

  await page.locator('input[type=file][multiple]').first().setInputFiles({
    name: 'guest.txt', mimeType: 'text/plain', buffer: Buffer.from('local file'),
  });
  await waitForSnapshot(page, data => data.attachments?.[0]?.name === 'guest.txt' && data.notes[0]?.content.includes(data.attachments[0].id));

  await page.locator('input[type=file][accept^="image/jpeg"]').setInputFiles({
    name: 'guest.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS1sAAAAASUVORK5CYII=', 'base64'),
  });
  await waitForSnapshot(page, data => data.notes[0]?.content.includes('data:image/png;base64,'));

  await context.setOffline(true);
  await title(page).fill('Edited offline');
  await waitNote(page, 'Edited offline');
  await context.setOffline(false);
  await page.reload();
  await sidebar(page).getByRole('button', { name: /^Guest folder/ }).click();
  await page.locator('.tanooki-desktop-note-row').filter({ hasText: 'Edited offline' }).click();
  await page.waitForFunction(() => document.querySelector('.tanooki-editor-title')?.value === 'Edited offline');

  const noteRow = name => page.locator('.tanooki-desktop-note-row').filter({ hasText: name });
  const menu = async (name, action) => {
    await noteRow(name).click({ button: 'right' });
    await page.getByRole('menuitem', { name: action, exact: true }).click();
  };
  await menu('Edited offline', 'Ghim');
  await menu('Edited offline', 'Tạo bản sao');
  await waitNote(page, 'Edited offline (copy)');
  const duplicated = await snapshot(page);
  const copy = duplicated.notes.find(note => note.title.endsWith('(copy)'));
  const copiedFile = duplicated.attachments.find(file => file.noteId === copy.id);
  assert.ok(copiedFile && copy.content.includes(copiedFile.id));
  assert.ok(duplicated.notes.find(note => note.id === initial.notes[0].id).pinned);
  await menu('Edited offline (copy)', 'Lưu trữ');
  await sidebar(page).getByRole('button', { name: /^Lưu trữ/ }).click();
  await menu('Edited offline (copy)', 'Chuyển vào thùng rác');
  await sidebar(page).getByRole('button', { name: /^Thùng rác/ }).click();
  await menu('Edited offline (copy)', 'Khôi phục');
  await sidebar(page).getByRole('button', { name: /^Lưu trữ/ }).click();
  await menu('Edited offline (copy)', 'Chuyển vào thùng rác');
  await sidebar(page).getByRole('button', { name: /^Thùng rác/ }).click();
  await menu('Edited offline (copy)', 'Xóa vĩnh viễn');
  await waitForSnapshot(page, data =>
    !data.notes.some(note => note.id === copy.id) && !data.attachments.some(file => file.noteId === copy.id));

  await sidebar(page).getByRole('button', { name: 'Cài đặt' }).click();
  await button(page, 'Tối').click();
  await waitForSnapshot(page, data => data.settings?.theme === 'dark');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: /Xuất dữ liệu JSON/ }).click();
  assert.match((await download).suggestedFilename(), /tanooki-data-.*\.json$/);
  assert.equal(await button(page, 'Thử đồng bộ ghi chú ngay').count(), 0);
  const imported = { ...initial.notes[0], id: 'imported-note', title: 'Guest import', folderId: null };
  await page.locator('input[type=file][accept="application/json"]').setInputFiles({
    name: 'guest-backup.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ notes: [imported], folders: [] })),
  });
  await waitNote(page, 'Guest import');
  assert.equal((await snapshot(page)).notes.length, 2);

  await guestButton(page).click();
  let dialog = page.getByRole('dialog');
  await dialog.waitFor();
  await dialog.getByRole('button', { name: 'Đăng ký', exact: true }).click();
  await dialog.getByRole('heading', { name: 'Tạo tài khoản' }).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });

  await guestButton(page).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Email', exact: true }).fill('invalid@example.com');
  await dialog.getByLabel('Mật khẩu', { exact: true }).fill('password123');
  await dialog.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await dialog.getByRole('alert').waitFor();
  await dialog.getByRole('textbox', { name: 'Email', exact: true }).fill('qa@example.com');
  await dialog.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await sidebar(page).getByRole('button', { name: 'Đăng xuất' }).waitFor();
  assert.equal(await guestButton(page).count(), 0);
  assert.equal(await sidebar(page).getByRole('button', { name: /^Guest folder/ }).count(), 0);
  await page.getByText('Cloud note', { exact: true }).first().waitFor();
  assert.equal(await page.evaluate(() => window.guestTest.rpcCalls.length), 0);
  await sidebar(page).getByRole('button', { name: 'Đăng xuất' }).click();
  await guestButton(page).waitFor();
  assert.ok((await snapshot(page)).notes.some(note => note.title === 'Edited offline'));
  assert.equal(await page.getByText('Cloud note', { exact: true }).count(), 0);
  assert.deepEqual(errors, []);

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  mobile.setDefaultTimeout(7000);
  await mobile.goto(url);
  await guestButton(mobile).waitFor();
  await mobile.getByRole('button', { name: /^Tất cả ghi chú/ }).click();
  await button(mobile, 'Tạo ghi chú mới').click();
  await title(mobile).fill('Mobile guest');
  await waitNote(mobile, 'Mobile guest');
  await guestButton(mobile).click();
  await mobile.getByRole('dialog').getByRole('button', { name: 'Đóng' }).click();
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.equal((await snapshot(mobile)).notes.length, 1);
  const otherTab = await context.newPage();
  await otherTab.goto(url);
  await guestButton(otherTab).waitFor();
  await Promise.all([page, otherTab].map((tab, index) => tab.evaluate(async name => {
    await window.guestTest.mutateGuestSnapshot(data => ({
      ...data, folders: [...data.folders, { id: name, name, parentId: null, createdAt: Date.now() }],
    }));
  }, `concurrent folder ${index}`)));
  assert.equal((await snapshot(page)).folders.filter(folder => folder.name.startsWith('concurrent folder')).length, 2);
  console.log('Guest desktop/mobile, notes, folders, trash, media, settings, JSON backup, offline edits, authentication, and concurrent storage passed');
} finally {
  await browser?.close();
  await server.close();
}
