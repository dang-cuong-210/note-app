import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const path = (value) => fileURLToPath(new URL(value, import.meta.url));

const server = await createServer({
  configFile: false,
  logLevel: 'error',
  plugins: [
    react(),
    {
      name: 'tanooki-mobile-smoke-entry',
      configureServer(vite) {
        vite.middlewares.use(async (request, response, next) => {
          if (request.url !== '/') return next();
          response.setHeader('Content-Type', 'text/html');
          response.end(await vite.transformIndexHtml(
            '/',
            '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/browser/guestMode.fixture.mjs"></script></body></html>',
          ));
        });
      },
    },
  ],
  resolve: {
    alias: [
      { find: '@/lib/supabase', replacement: path('./browser/noteSyncRecovery.mock.mjs') },
      { find: '@', replacement: path('../src') },
    ],
  },
  server: { host: '127.0.0.1', port: 0 },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator('.tanooki-mobile-home-brand').waitFor();

  // 1. Guest Mode: create a notebook, long press it and customize the cover.
  await page.getByRole('button', { name: /^Sổ tay/ }).click();
  await page.getByRole('heading', { name: 'Sổ tay' }).waitFor();
  await page.getByRole('button', { name: 'Tạo sổ tay' }).click();
  const create = page.getByRole('dialog', { name: 'Tạo sổ tay' });
  await create.getByLabel('Tên thư mục').fill('QA Mobile Notebook');
  await create.getByRole('button', { name: 'Tạo', exact: true }).click();
  const card = page.locator('[data-mobile-context-kind="folder"][data-mobile-context-title="QA Mobile Notebook"]');
  await card.waitFor();
  await page.waitForFunction(async () =>
    (await window.guestTest.loadGuestSnapshot()).folders.some((folder) => folder.name === 'QA Mobile Notebook'),
  );

  const bounds = await card.boundingBox();
  assert.ok(bounds, 'Notebook card must be visible');
  const pointer = {
    pointerType: 'touch', pointerId: 5, button: 0,
    clientX: Math.round(bounds.x + bounds.width / 2),
    clientY: Math.round(bounds.y + bounds.height / 2),
  };
  await card.dispatchEvent('pointerdown', pointer);
  await page.getByRole('menuitem', { name: 'Chỉnh sửa bìa' }).waitFor();
  await card.dispatchEvent('pointerup', pointer);
  await page.getByRole('menuitem', { name: 'Chỉnh sửa bìa' }).click();

  const editor = page.getByRole('dialog', { name: 'Chỉnh sửa bìa sổ tay' });
  await editor.waitFor();
  await editor.getByLabel('Tiêu đề bìa').fill('Bìa QA');
  await editor.getByRole('button', { name: 'Màu #526b58' }).click();
  await editor.getByRole('tab', { name: 'Sticker' }).click();
  await editor.getByRole('button', { name: 'Thêm sticker ⭐' }).click();
  await editor.getByRole('button', { name: /Xong/ }).click();
  await editor.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);

  // Cover properties persist across reload in the device-scoped guest workspace.
  await page.reload();
  await page.getByRole('button', { name: /^Sổ tay/ }).click();
  await page.locator('[data-mobile-context-title="QA Mobile Notebook"]').getByText('Bìa QA').waitFor();

  // 2. Planner: create a guest project and task; visit every mobile view.
  await page.getByRole('button', { name: 'Quay lại trang chủ' }).click();
  await page.getByRole('button', { name: 'Thêm', exact: true }).click();
  await page.getByRole('button', { name: 'Planner', exact: true }).click();
  await page.getByRole('heading', { name: 'Dự án của tôi' }).waitFor();
  await page.getByRole('button', { name: 'Dự án mới' }).click();
  await page.getByLabel('Tên dự án').fill('QA Phone Planner');
  await page.getByRole('button', { name: 'Tạo dự án', exact: true }).click();
  await page.getByRole('button', { name: 'Thêm việc' }).click();
  await page.getByLabel('Tên công việc').fill('QA task trên điện thoại');
  await page.getByRole('button', { name: 'Lưu công việc' }).click();
  await page.locator('.tanooki-planner-task-card').filter({ hasText: 'QA task trên điện thoại' }).waitFor();
  for (const mode of ['Kanban', 'Mind Map', 'Lịch', 'Timeline', 'Danh sách']) {
    await page.getByRole('button', { name: mode, exact: true }).click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true,
      'Unexpected viewport overflow in ' + mode);
  }
  await page.waitForFunction(() => {
    const data = JSON.parse(localStorage.getItem('tanooki:planner:guest:v1') || '{}');
    return data.projects?.some((project) => project.name === 'QA Phone Planner')
      && data.tasks?.some((task) => task.title === 'QA task trên điện thoại');
  });
  await page.reload();
  await page.getByRole('button', { name: 'Thêm', exact: true }).click();
  await page.getByRole('button', { name: 'Planner', exact: true }).click();
  await page.getByRole('button', { name: /QA Phone Planner/ }).click();
  await page.locator('.tanooki-planner-task-card').filter({ hasText: 'QA task trên điện thoại' }).waitFor();

  assert.deepEqual(errors, [], 'Browser must not throw uncaught exceptions');
  console.log('PASS: mobile 390x844 / Guest notebook cover / Planner five views / reload persistence');
} finally {
  if (browser) await browser.close();
  await server.close();
}
