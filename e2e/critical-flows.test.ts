import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASSWORD = 'e2e-password';
let dataDir = '';
let base = '';
let server: ChildProcess | null = null;
let browser: Browser | null = null;
let context: BrowserContext | null = null;
let page: Page | null = null;
const pageErrors: string[] = [];

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitHealth() {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try { const res = await fetch(base + '/api/health'); if (res.ok) return; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server did not become ready');
}

async function createDoc(title: string, blocks: any[], extra: Record<string, any> = {}) {
  const spaces = await (await context!.request.get(base + '/api/spaces')).json();
  const res = await context!.request.post(base + '/api/documents', { data: { title, spaceId: spaces[0].id, blocks, ...extra } });
  assert.equal(res.status(), 201);
  return await res.json();
}

before(async () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'server', 'dist', 'index.js')), 'run pnpm build before e2e');
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'craft-web-e2e-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['server/dist/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, APP_PASSWORD: PASSWORD, WEB_DIST: path.join(ROOT, 'web', 'dist') },
    stdio: 'ignore',
  });
  await waitHealth();
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome', headless: true });
  context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  page = await context.newPage();
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  await page.goto(base + '/');
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForSelector('.sidebar', { timeout: 15000 });
});


after(async () => {
  await browser?.close();
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 200));
    if (server.exitCode === null) server.kill('SIGKILL');
  }
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

test('login lands on gallery and loads the document library', async () => {
  await page!.waitForSelector('.gallery-title', { timeout: 10000 });
  assert.match(await page!.locator('.gallery-title').innerText(), /所有文档/);
  const hasGalleryChunk = await page!.evaluate(() => performance.getEntriesByType('resource').some((r) => /DocGallery-.*\.js/.test(r.name)));
  assert.equal(hasGalleryChunk, true);
  const hasEditorChunk = await page!.evaluate(() => performance.getEntriesByType('resource').some((r) => /EditorPane-.*\.js/.test(r.name)));
  assert.equal(hasEditorChunk, false, 'editor chunk should be lazy-loaded only on doc route');
});

test('deep link, link menu edit, child navigation and browser history', async () => {
  const child = await createDoc('E2E 子页', [{ id: 'e2e-c1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '子页正文', styles: {} }], children: [] }]);
  const parent = await createDoc('E2E 父页', [
    { id: 'e2e-p1', type: 'paragraph', props: {}, content: [
      { type: 'text', text: '访问 ', styles: {} },
      { type: 'link', href: 'https://example.com/orig', content: [{ type: 'text', text: '示例链接', styles: {} }] },
    ], children: [] },
    { id: 'e2e-p2', type: 'pageLink', props: { docId: child.id, title: child.title, icon: '📄' }, children: [] },
  ]);

  await page!.goto(base + '/doc/' + parent.id);
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 父页'), undefined, { timeout: 10000 });
  await page!.reload();
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 父页'), undefined, { timeout: 10000 });
  assert.equal(new URL(page!.url()).pathname, '/doc/' + parent.id);

  const linkSel = 'a[data-inline-content-type="link"]';
  await page!.waitForSelector(linkSel, { timeout: 10000 });
  const pagesBefore = context!.pages().length;
  await page!.click(linkSel);
  await page!.waitForSelector('.cw-link-menu', { timeout: 3000 });
  assert.equal(context!.pages().length, pagesBefore, 'external link click must not open a new tab');
  assert.match(await page!.locator('.cw-link-menu').innerText(), /编辑链接/);

  await page!.click('.cw-link-menu .cw-link-edit-btn:not(.cw-link-remove)');
  await page!.fill('.cw-link-edit input', 'https://example.com/edited');
  await page!.click('.cw-link-edit button');
  await page!.waitForSelector('.cw-link-menu', { state: 'hidden', timeout: 3000 });
  await page!.waitForFunction(() => document.querySelector('a[data-inline-content-type="link"]')?.getAttribute('href') === 'https://example.com/edited', undefined, { timeout: 4000 });
  await page!.waitForTimeout(1300);
  const saved = await (await context!.request.get(base + '/api/documents/' + parent.id)).json();
  const savedParagraph = saved.blocks.find((b: any) => b.id === 'e2e-p1');
  assert.equal(savedParagraph.content.find((c: any) => c.type === 'link').href, 'https://example.com/edited');

  await page!.click('.cw-pagelink-card');
  await page!.waitForFunction((cid) => location.pathname === '/doc/' + cid && document.querySelector('.doc-title-input')?.value?.includes('E2E 子页'), child.id, { timeout: 8000 });
  assert.match(await page!.locator('.parent-back-btn').innerText(), /返回父页/);
  assert.match(await page!.locator('.breadcrumb.has-parent').innerText(), /E2E 父页/);
  await page!.click('.parent-back-btn');
  await page!.waitForFunction((pid) => location.pathname === '/doc/' + pid, parent.id, { timeout: 8000 });
  await page!.goBack();
  await page!.waitForFunction((cid) => location.pathname === '/doc/' + cid, child.id, { timeout: 8000 });
  await page!.goForward();
  await page!.waitForFunction((pid) => location.pathname === '/doc/' + pid, parent.id, { timeout: 8000 });
});

test('block layout persists after reload and custom-color stub is gone', async () => {
  const doc = await createDoc('E2E 布局页', [{ id: 'e2e-l1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '布局测试段落', styles: {} }], children: [] }]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 布局页'), undefined, { timeout: 10000 });
  await page!.waitForSelector('.bn-block-outer[data-id="e2e-l1"]', { timeout: 10000 });
  await page!.click('.bn-inline-content');
  await page!.click('.tool-capsule .capsule-icon[title="格式"]');
  await page!.waitForSelector('button[title="大布局"]', { timeout: 5000 });
  assert.equal(await page!.locator('.fmt-color-custom').count(), 0);
  await page!.click('button[title="大布局"]');
  await page!.waitForFunction(() => document.querySelector('.bn-block-outer[data-id="e2e-l1"]')?.getAttribute('data-cw-layout') === 'large', undefined, { timeout: 5000 });
  await page!.waitForTimeout(1300);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.blocks.find((b: any) => b.id === 'e2e-l1').props.layout, 'large');
  await page!.reload();
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 布局页'), undefined, { timeout: 10000 });
  await page!.waitForFunction(() => document.querySelector('.bn-block-outer[data-id="e2e-l1"]')?.getAttribute('data-cw-layout') === 'large', undefined, { timeout: 5000 });
});

test('theme can follow the operating system preference', async () => {
  await page!.goto(base + '/');
  await page!.waitForSelector('.sb-theme-btn', { timeout: 10000 });
  // Default dark -> light -> system
  await page!.click('.sb-theme-btn');
  await page!.click('.sb-theme-btn');
  assert.equal(await page!.evaluate(() => localStorage.getItem('cw-theme')), 'system');
  await page!.emulateMedia({ colorScheme: 'light' });
  await page!.waitForFunction(() => document.documentElement.dataset.theme === 'light', undefined, { timeout: 3000 });
  await page!.emulateMedia({ colorScheme: 'dark' });
  await page!.waitForFunction(() => document.documentElement.dataset.theme === 'dark', undefined, { timeout: 3000 });
  assert.deepEqual(pageErrors, []);
});

test('version history restores content and trash restores or wipes documents', async () => {
  const block = (text: string) => ({ id: 'e2e-v1', type: 'paragraph', props: {}, content: [{ type: 'text', text, styles: {} }], children: [] });
  const doc = await createDoc('E2E 版本与回收站页', [block('第一版 E2E 内容')]);

  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 版本与回收站页'), undefined, { timeout: 10000 });
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.click('button[title="信息"]');
  await page!.click('.panel-action:has-text("版本历史")');
  await page!.waitForSelector('.version-modal', { timeout: 5000 });
  await page!.click('.version-modal button:has-text("创建快照")');
  await page!.waitForSelector('.version-modal .trash-row', { timeout: 5000 });
  await page!.click('.version-modal button.icon-btn');
  await page!.waitForSelector('.version-modal', { state: 'hidden', timeout: 3000 });

  const put = await context!.request.put(base + '/api/documents/' + doc.id, { data: { blocks: [block('第二版 E2E 内容')] } });
  assert.equal(put.status(), 200);
  await page!.reload();
  await page!.waitForFunction(() => document.querySelector('.editor-host .bn-editor')?.textContent?.includes('第二版 E2E 内容'), undefined, { timeout: 10000 });

  await page!.click('button[title="信息"]');
  await page!.click('.panel-action:has-text("版本历史")');
  await page!.waitForSelector('.version-modal .trash-row', { timeout: 5000 });
  page!.once('dialog', (d) => d.accept());
  await page!.click('.version-modal .trash-row button:has-text("恢复此版本")');
  await page!.waitForSelector('.version-modal', { state: 'hidden', timeout: 8000 });
  await page!.waitForFunction(() => document.querySelector('.editor-host .bn-editor')?.textContent?.includes('第一版 E2E 内容'), undefined, { timeout: 8000 });

  assert.equal((await context!.request.delete(base + '/api/documents/' + doc.id)).status(), 200);
  await page!.goto(base + '/');
  await page!.waitForSelector('.sidebar', { timeout: 10000 });
  await page!.click('.sidebar-foot button[title="回收站"]');
  await page!.waitForSelector('.trash-modal .trash-row', { timeout: 5000 });
  assert.match(await page!.locator('.trash-modal').innerText(), /E2E 版本与回收站页/);
  await page!.click('.trash-modal .trash-row button:has-text("恢复")');
  await page!.waitForSelector('.trash-modal .trash-row', { state: 'hidden', timeout: 5000 });
  await page!.click('.trash-modal button.icon-btn');
  await page!.waitForSelector('.trash-modal', { state: 'hidden', timeout: 3000 });
  await page!.waitForFunction(() => document.body.textContent?.includes('E2E 版本与回收站页'), undefined, { timeout: 5000 });

  assert.equal((await context!.request.delete(base + '/api/documents/' + doc.id)).status(), 200);
  await page!.click('.sidebar-foot button[title="回收站"]');
  await page!.waitForSelector('.trash-modal .trash-row', { timeout: 5000 });
  page!.once('dialog', (d) => d.accept());
  await page!.click('.trash-modal .trash-row button:has-text("永久删除")');
  await page!.waitForSelector('.trash-modal .trash-row', { state: 'hidden', timeout: 5000 });
  assert.equal((await context!.request.get(base + '/api/documents/' + doc.id)).status(), 404);
});

test('format panel reflects the selection and keeps it after formatting', async () => {
  const doc = await createDoc('E2E 格式联动页', [{ id: 'e2e-f1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '格式联动测试文字', styles: {} }], children: [] }]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 格式联动页'), undefined, { timeout: 10000 });
  await page!.waitForSelector('.bn-inline-content', { timeout: 10000 });
  await page!.click('.tool-capsule .capsule-icon[title="格式"]');
  await page!.waitForSelector('.format-tab', { timeout: 5000 });
  await page!.click('.bn-inline-content');
  await page!.keyboard.press('ControlOrMeta+A');
  await page!.click('button[title="斜体"]');
  await page!.waitForFunction(() => document.querySelector('button[title="斜体"]')?.classList.contains('active'), undefined, { timeout: 3000 });
  const afterFormat = await page!.evaluate(() => {
    const sel = window.getSelection();
    const italicBtn = document.querySelector('button[title="斜体"]');
    return { selected: sel?.toString() || '', collapsed: Boolean(sel?.isCollapsed), italicDom: Boolean(document.querySelector('.bn-inline-content em, .bn-inline-content i')), pressed: italicBtn?.getAttribute('aria-pressed') };
  });
  assert.equal(afterFormat.selected.includes('格式联动测试文字'), true, 'selection must survive formatting');
  assert.equal(afterFormat.collapsed, false);
  assert.equal(afterFormat.italicDom, true);
  assert.equal(afterFormat.pressed, 'true');

  await page!.waitForTimeout(1200);
  await page!.reload();
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 格式联动页'), undefined, { timeout: 10000 });
  await page!.click('.tool-capsule .capsule-icon[title="格式"]');
  await page!.waitForSelector('.format-tab', { timeout: 5000 });
  await page!.click('.bn-inline-content');
  await page!.keyboard.press('ControlOrMeta+A');
  await page!.waitForFunction(() => document.querySelector('button[title="斜体"]')?.classList.contains('active'), undefined, { timeout: 3000 });
  assert.equal(await page!.locator('button[title="斜体"]').getAttribute('aria-pressed'), 'true', 'menu state must reflect persisted italic content');

  await page!.click('button[title="斜体"]');
  await page!.waitForFunction(() => !document.querySelector('button[title="斜体"]')?.classList.contains('active'), undefined, { timeout: 3000 });
  const afterToggleOff = await page!.evaluate(() => ({ collapsed: Boolean(window.getSelection()?.isCollapsed), text: window.getSelection()?.toString() || '' }));
  assert.equal(afterToggleOff.collapsed, false, 'selection must survive toggling formatting off');
  assert.equal(afterToggleOff.text.includes('格式联动测试文字'), true);
});

test('page cards keep one consistent width across 3-card and 5-card rows', async () => {
  const card = (i: number) => ({ id: 'pc' + i, type: 'pageLink', props: { docId: '', title: '卡片 ' + i, icon: '📄', description: '说明文字', tone: i <= 3 ? 'white' : 'pink' }, children: [] });
  const doc = await createDoc('E2E 卡片宽度页', [
    card(1), card(2), card(3),
    { id: 'pc-h', type: 'heading', props: { level: 2 }, content: [{ type: 'text', text: '第二组', styles: {} }], children: [] },
    card(4), card(5), card(6), card(7), card(8),
  ], { pageStyle: { 'page-width': 'wide' } });
  await page!.setViewportSize({ width: 1700, height: 900 });
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForFunction(() => document.querySelectorAll('.cw-pagecard').length === 8, undefined, { timeout: 10000 });
  const metrics = await page!.evaluate(() => Array.from(document.querySelectorAll('.cw-pagecard')).map((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, radius: cs.borderTopLeftRadius, shadow: cs.boxShadow }; }));
  const widths = metrics.map((m) => m.w); const heights = metrics.map((m) => m.h);
  assert.ok(Math.max(...widths) - Math.min(...widths) <= 1, `all page cards should share the same width, got ${JSON.stringify(widths)}`);
  assert.ok(Math.max(...heights) - Math.min(...heights) <= 1, `all page cards should share the same height, got ${JSON.stringify(heights)}`);
  assert.equal(new Set(metrics.map((m) => m.radius)).size, 1, 'all page cards should share one corner radius');
  assert.equal(new Set(metrics.map((m) => m.shadow)).size, 1, 'all tones should share one shadow style');
  const rows = await page!.evaluate(() => Array.from(document.querySelectorAll('.cw-pagecard')).map((el) => Math.round(el.getBoundingClientRect().top)));
  assert.equal(rows[0], rows[1]);
  assert.equal(rows[1], rows[2], 'three cards share the first row');
  assert.ok(rows[3] > rows[0], 'heading starts a new card row');
  assert.equal(rows[3], rows[6], 'four cards share the next auto-fill row');
  assert.ok(rows[7] > rows[6], 'the fifth card wraps to a new row');
  await page!.setViewportSize({ width: 1280, height: 860 });
});

test('dark document colors work and the page icon sits inline with the title', async () => {
  const doc = await createDoc('E2E 深色文档页', [{ id: 'e2e-d1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '深色页面正文', styles: {} }], children: [] }], { icon: '📖', pageStyle: { 'doc-color': '#1f1f1f', 'text-color': '#1f2225' } });
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 深色文档页'), undefined, { timeout: 10000 });
  await page!.waitForSelector('.doc-title-block .doc-icon-btn.big', { timeout: 5000 });
  const layout = await page!.evaluate(() => {
    const block = document.querySelector('.doc-title-block'); const icon = block?.querySelector('.doc-icon-btn.big'); const input = block?.querySelector('.doc-title-input');
    const ir = icon?.getBoundingClientRect(); const tr = input?.getBoundingClientRect(); const page = document.querySelector('.doc-page'); const sheet = document.querySelector('.doc-sheet'); const paragraph = document.querySelector('.bn-inline-content');
    const br = block?.getBoundingClientRect();
    return { display: block ? getComputedStyle(block).display : null, blockLeft: br?.left || 0, blockBorder: block ? getComputedStyle(block).borderBottomWidth : null, iconLeft: ir?.left || 0, iconRight: ir?.right || 0, titleLeft: tr?.left || 0, iconCenterY: ir ? (ir.top + ir.bottom) / 2 : 0, titleCenterY: tr ? (tr.top + tr.bottom) / 2 : 0, color: page ? getComputedStyle(page).color : null, titleColor: input ? getComputedStyle(input).color : null, bodyColor: paragraph ? getComputedStyle(paragraph).color : null, background: sheet ? getComputedStyle(sheet).backgroundColor : null };
  });
  assert.equal(layout.display, 'flex');
  assert.equal(layout.blockBorder, '1px');
  assert.ok(layout.blockLeft <= layout.iconLeft + 1, 'title divider should span the full block including the icon');
  assert.ok(layout.iconRight <= layout.titleLeft + 12, 'icon and title should be on one row');
  assert.ok(Math.abs(layout.iconCenterY - layout.titleCenterY) <= 1.5, 'icon and title should be vertically centered');
  assert.equal(layout.color, 'rgb(232, 232, 232)', 'dark document should default to light text');
  assert.equal(layout.titleColor, layout.bodyColor, 'title should use the same color as document text');
  assert.equal(layout.background, 'rgb(31, 31, 31)', 'dark document color should be applied');

  await page!.click('button[title="样式"]');
  await page!.waitForSelector('.style-tab', { timeout: 5000 });
  await page!.click('.style-row:has-text("文档颜色") .style-swatch-btn');
  await page!.waitForSelector('.style-inline-pop .color-swatch', { timeout: 3000 });
  assert.ok((await page!.locator('.style-inline-pop .color-swatch').count()) >= 12, 'document color palette should include dark options');
  await page!.click('.style-swatch-btn[title="文档颜色"]').catch(() => {});
});

test('backup modal creates and lists a backup', async () => {
  await page!.goto(base + '/');
  await page!.waitForSelector('.sidebar', { timeout: 10000 });
  await page!.click('.sidebar-foot button[title="备份"]');
  await page!.waitForSelector('.backup-modal', { timeout: 5000 });
  await page!.click('.backup-modal button:has-text("立即备份")');
  await page!.waitForSelector('.backup-modal .trash-row', { timeout: 8000 });
  const rowText = await page!.locator('.backup-modal .trash-row').first().innerText();
  assert.match(rowText, /craftweb-\d{8}-\d{6}.*\.db/);
  assert.equal(await page!.locator('.backup-modal .trash-row a.ghost-btn').first().getAttribute('download') !== null, true);
});

test('topbar capsule hides while the inspector is open and can be closed from the panel', async () => {
  const doc = await createDoc('E2E 检查器开关页', [{ id: 'e2e-i1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '检查器测试', styles: {} }], children: [] }]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 检查器开关页'), undefined, { timeout: 10000 });
  await page!.waitForSelector('.tool-capsule', { timeout: 5000 });
  await page!.click('.tool-capsule .capsule-icon[title="格式"]');
  await page!.waitForSelector('.inspector-panel', { timeout: 5000 });
  assert.equal(await page!.locator('.tool-capsule').isVisible(), false, 'format capsule should hide when inspector is open');
  await page!.click('.inspector-close');
  await page!.waitForSelector('.inspector-panel', { state: 'hidden', timeout: 3000 });
  assert.equal(await page!.locator('.tool-capsule').isVisible(), true, 'format capsule should return after closing inspector');
});

test('focus decoration can be toggled off again', async () => {
  const doc = await createDoc('E2E 焦点装饰页', [{ id: 'e2e-q1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '焦点切换测试', styles: {} }], children: [] }]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 焦点装饰页'), undefined, { timeout: 10000 });
  await page!.waitForSelector('.bn-inline-content', { timeout: 10000 });
  await page!.click('.tool-capsule .capsule-icon[title="格式"]');
  await page!.waitForSelector('.format-tab', { timeout: 5000 });
  await page!.click('.bn-inline-content');
  const focusBtn = 'button[title^="焦点装饰"]';
  await page!.click(focusBtn);
  await page!.waitForFunction(() => document.querySelector('button[title^="焦点装饰"]')?.classList.contains('active'), undefined, { timeout: 3000 });
  await page!.click(focusBtn);
  await page!.waitForFunction(() => !document.querySelector('button[title^="焦点装饰"]')?.classList.contains('active'), undefined, { timeout: 3000 });
  await page!.waitForFunction(() => !document.querySelector('.bn-block-content[data-content-type="quote"]'), undefined, { timeout: 3000 });
  await page!.waitForTimeout(1200);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.blocks.find((b: any) => b.id === 'e2e-q1').type, 'paragraph');
});

test('task list matches Craft alignment and can be cancelled', async () => {
  const doc = await createDoc('E2E 列表对齐页', [
    { id: 'e2e-a1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '普通段落文字', styles: {} }], children: [] },
    { id: 'e2e-a2', type: 'checkListItem', props: { checked: false }, content: [{ type: 'text', text: '任务列表文字', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 列表对齐页'), undefined, { timeout: 10000 });
  await page!.waitForSelector('.bn-block-content[data-content-type="checkListItem"]', { timeout: 10000 });
  const alignment = await page!.evaluate(() => {
    const p = document.querySelector('.bn-block-content[data-content-type="paragraph"] .bn-inline-content');
    const c = document.querySelector('.bn-block-content[data-content-type="checkListItem"] .bn-inline-content');
    const box = document.querySelector('.bn-block-content[data-content-type="checkListItem"] input');
    if (!p || !c || !box) return null;
    const br = box.getBoundingClientRect(); const cr = c.getBoundingClientRect();
    return { paragraphLeft: p.getBoundingClientRect().left, taskLeft: cr.left, checkboxLeft: br.left, checkboxRight: br.right, checkboxCenterY: (br.top + br.bottom) / 2, textCenterY: (cr.top + cr.bottom) / 2 };
  });
  assert.ok(alignment, 'expected paragraph and checklist elements');
  assert.ok(Math.abs(alignment!.paragraphLeft - alignment!.checkboxLeft) <= 4, `checkbox should align with the paragraph left edge: ${JSON.stringify(alignment)}`);
  assert.ok(alignment!.taskLeft - alignment!.paragraphLeft >= 24 && alignment!.taskLeft - alignment!.paragraphLeft <= 30, `task text should be indented ~27px like Craft: ${JSON.stringify(alignment)}`);
  assert.ok(alignment!.checkboxRight <= alignment!.taskLeft + 1, 'checkbox should sit directly left of the text');
  assert.ok(Math.abs(alignment!.checkboxCenterY - alignment!.textCenterY) <= 1.5, `checkbox should be vertically centered with the text line: ${JSON.stringify(alignment)}`);

  await page!.click('.tool-capsule .capsule-icon[title="格式"]');
  await page!.waitForSelector('.format-tab', { timeout: 5000 });
  await page!.click('.bn-block-content[data-content-type="checkListItem"] .bn-inline-content');
  await page!.waitForFunction(() => document.querySelector('button[title="任务列表"]')?.classList.contains('active'), undefined, { timeout: 3000 });
  await page!.click('button[title="任务列表"]');
  await page!.waitForFunction(() => !document.querySelector('button[title="任务列表"]')?.classList.contains('active'), undefined, { timeout: 3000 });
  await page!.waitForFunction(() => !document.querySelector('.bn-block-content[data-content-type="checkListItem"]'), undefined, { timeout: 3000 });
  await page!.waitForTimeout(1200);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.blocks.find((b: any) => b.id === 'e2e-a2').type, 'paragraph');
});

test('quick open searches with highlights and opens results via keyboard', async () => {
  const doc = await createDoc('E2E 快速打开目标文档', [
    { id: 'e2e-qo1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'quickopen alpha 正文关键词', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/');
  await page!.waitForSelector('.sidebar', { timeout: 10000 });
  await page!.waitForTimeout(300);
  const navLabels = await page!.evaluate(() => Array.from(document.querySelectorAll('.sidebar .sb-nav .sb-row')).map((b) => b.textContent || ''));
  assert.ok(!navLabels.some((l) => l.includes('日历')), 'calendar entry removed');
  assert.ok(!navLabels.some((l) => l.includes('任务')), 'task entry removed');
  assert.ok(!navLabels.some((l) => l.includes('今日笔记')), 'today note entry removed');
  await page!.keyboard.press('Control+K');
  await page!.waitForSelector('.quick-panel', { timeout: 5000 });
  assert.ok(await page!.locator('.quick-section').count() > 0, 'empty query shows quick actions');
  const actionLabels = await page!.evaluate(() => Array.from(document.querySelectorAll('.quick-panel .quick-item-title')).map((b) => b.textContent || ''));
  assert.ok(!actionLabels.includes('日历'), 'calendar quick action removed');
  assert.ok(!actionLabels.includes('任务'), 'task quick action removed');
  assert.ok(!actionLabels.includes('今日笔记'), 'today note quick action removed');
  await page!.fill('.quick-panel input', 'quickopen');
  await page!.waitForSelector('.quick-panel .quick-item mark', { timeout: 5000 });
  const marks = await page!.evaluate(() => Array.from(document.querySelectorAll('.quick-panel .quick-item mark')).map((m) => (m.textContent || '').toLowerCase()));
  assert.ok(marks.some((m) => m === 'quickopen'), 'matched text should be highlighted');
  assert.ok(await page!.locator('.quick-panel .quick-item').count() >= 1);
  const before = await page!.evaluate(() => document.querySelector('.quick-panel .quick-item.active .quick-item-title')?.textContent || '');
  await page!.keyboard.press('ArrowDown');
  const after = await page!.evaluate(() => document.querySelector('.quick-panel .quick-item.active .quick-item-title')?.textContent || '');
  const count = await page!.locator('.quick-panel .quick-item').count();
  if (count > 1) assert.notEqual(before, after, 'ArrowDown should move the active result');
  else assert.equal(before, after);
  await page!.fill('.quick-panel input', 'E2E 快速打开目标文档');
  await page!.waitForFunction(() => document.querySelector('.quick-panel .quick-item-title')?.textContent?.includes('E2E 快速打开目标文档'), undefined, { timeout: 5000 });
  await page!.keyboard.press('Enter');
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 快速打开目标文档'), undefined, { timeout: 10000 });
  assert.equal(await page!.locator('.quick-panel').count(), 0);
  await page!.keyboard.press('Control+K');
  await page!.waitForSelector('.quick-panel', { timeout: 5000 });
  await page!.keyboard.press('Escape');
  await page!.waitForFunction(() => !document.querySelector('.quick-panel'), undefined, { timeout: 3000 });
});

test('backup can be restored from the modal and rolls back later changes', async () => {
  const before = await createDoc('E2E 恢复前文档', []);
  const created = await context!.request.post(base + '/api/backups');
  assert.equal(created.status(), 201);
  const backupName = (await created.json()).name;
  const after = await createDoc('E2E 恢复后新增文档', []);
  await page!.goto(base + '/');
  await page!.waitForSelector('.gallery-title', { timeout: 10000 });
  await page!.waitForFunction(() => document.body.textContent?.includes('E2E 恢复后新增文档'), undefined, { timeout: 10000 });
  await page!.click('.sidebar .sb-foot button[title="备份"]');
  await page!.waitForSelector('.backup-modal', { timeout: 5000 });
  await page!.waitForFunction((name) => Array.from(document.querySelectorAll('.backup-modal .trash-title')).some((el) => el.textContent === name), backupName, { timeout: 5000 });
  const row = page!.locator('.backup-modal .trash-row').filter({ hasText: backupName });
  page!.once('dialog', (d) => void d.accept());
  await Promise.all([
    page!.waitForNavigation({ waitUntil: 'load' }),
    row.locator('button.backup-restore').click(),
  ]);
  await page!.waitForSelector('.gallery-title', { timeout: 10000 });
  await page!.waitForFunction(() => !document.body.textContent?.includes('E2E 恢复后新增文档'), undefined, { timeout: 10000 });
  const docs = await (await context!.request.get(base + '/api/documents')).json();
  assert.ok(docs.some((d: any) => d.id === before.id), 'documents from the backup are restored');
  assert.ok(!docs.some((d: any) => d.id === after.id), 'documents created after the backup are rolled back');
  assert.ok(await page!.locator('.sidebar').count() > 0, 'session should still be valid after restore');
});

test('HTML export downloads the rendered document and print mode hides app chrome', async () => {
  const doc = await createDoc('E2E 导出文档', [
    { id: 'e2e-x1', type: 'heading', props: { level: 2 }, content: [{ type: 'text', text: '导出标题' }], children: [] },
    { id: 'e2e-x2', type: 'paragraph', props: {}, content: [{ type: 'text', text: '导出正文', styles: { bold: true } }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForFunction(() => document.querySelector('.doc-title-input')?.value?.includes('E2E 导出文档'), undefined, { timeout: 10000 });
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.click('button[title="信息"]');
  await page!.waitForSelector('.panel-action:has-text("导出 HTML")', { timeout: 5000 });
  const [download] = await Promise.all([
    page!.waitForEvent('download'),
    page!.click('.panel-action:has-text("导出 HTML")'),
  ]);
  const filePath = await download.path();
  assert.ok(filePath, 'download should produce a file');
  const html = fs.readFileSync(filePath, 'utf8');
  assert.match(html, /<h2>导出标题<\/h2>/);
  assert.match(html, /<strong>导出正文<\/strong>/);
  assert.match(html, /E2E 导出文档/);
  assert.match(html, /<!doctype html>/i);
  await page!.emulateMedia({ media: 'print' });
  const display = await page!.evaluate(() => ({
    sidebar: getComputedStyle(document.querySelector('.sidebar') as Element).display,
    topbar: document.querySelector('.doc-topbar') ? getComputedStyle(document.querySelector('.doc-topbar') as Element).display : null,
  }));
  assert.equal(display.sidebar, 'none');
  assert.equal(display.topbar, 'none');
  await page!.emulateMedia({ media: 'screen' });
  assert.ok(await page!.locator('.panel-action:has-text("打印 / 导出 PDF")').count() > 0, 'print/PDF action should be available');
});

test('gallery and document pages keep a stable layout while loading', async () => {
  const target = await createDoc('E2E CLS 目标页', [
    { id: 'e2e-cls-h', type: 'heading', props: { level: 2 }, content: [{ type: 'text', text: '布局稳定测试', styles: {} }], children: [] },
    ...Array.from({ length: 12 }, (_, i) => ({ id: 'e2e-cls-card-' + i, type: 'pageLink', props: { docId: 'x', title: '卡片 ' + i, description: '描述', icon: '📄' }, children: [] })),
    ...Array.from({ length: 6 }, (_, i) => ({ id: 'e2e-cls-tone-' + i, type: 'pageLink', props: { docId: 'x', title: '带色卡片 ' + i, description: '用于检查行内卡片布局是否稳定', icon: '📄', tone: ['white', 'gray', 'green'][i % 3] }, children: [] })),
    ...Array.from({ length: 8 }, (_, i) => ({ id: 'e2e-cls-p-' + i, type: 'paragraph', props: {}, content: [{ type: 'text', text: '段落 ' + i + ' ' + '内容'.repeat(40), styles: {} }], children: [] })),
  ]);
  const source = await createDoc('E2E CLS 来源页', [
    { id: 'e2e-cls-link', type: 'paragraph', props: {}, content: [{ type: 'link', href: 'craftweb://doc/' + target.id, content: [{ type: 'text', text: '指向目标页的链接', styles: {} }] }], children: [] },
  ]);
  const inject = () => {
    const w = window as any;
    w.__cls = 0;
    new w.PerformanceObserver((list: any) => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) w.__cls += entry.value; }).observe({ type: 'layout-shift', buffered: true });
  };
  const fresh = await context!.newPage();
  await fresh.addInitScript(inject);
  await fresh.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await fresh.waitForSelector('.doc-card', { timeout: 10000 });
  await fresh.waitForTimeout(900);
  const home = await fresh.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('.doc-card'));
    const heights = cards.map((c) => c.getBoundingClientRect().height);
    return { cls: (window as any).__cls, count: cards.length, spread: heights.length ? Math.max(...heights) - Math.min(...heights) : 0 };
  });
  assert.ok(home.count > 0);
  assert.ok(home.spread <= 2, `gallery cards should share one height: spread ${home.spread}px`);
  assert.ok(home.cls < 0.05, `gallery should not shift while loading: CLS ${home.cls}`);
  await fresh.goto(base + '/doc/' + target.id, { waitUntil: 'domcontentloaded' });
  await fresh.waitForSelector('.editor-host', { timeout: 10000 });
  await fresh.waitForSelector('.backlinks', { timeout: 8000 });
  await fresh.waitForTimeout(900);
  const docCls = await fresh.evaluate(() => (window as any).__cls);
  assert.ok(docCls < 0.05, `document page should not shift while loading: CLS ${docCls}`);
  await fresh.close();
  await context!.request.delete(base + '/api/documents/' + target.id);
  await context!.request.delete(base + '/api/documents/' + source.id);
});

test('info panel folder and tag controls match plain property rows', async () => {
  const spaces = await (await context!.request.get(base + '/api/spaces')).json();
  const folderRes = await context!.request.post(base + '/api/folders', { data: { name: 'E2E 样式文件夹', spaceId: spaces[0].id } });
  assert.equal(folderRes.status(), 201);
  const folder = await folderRes.json();
  const doc = await createDoc('E2E 属性行样式', [], { folderId: folder.id });
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host', { timeout: 10000 });
  await page!.click('button[title="信息"]');
  await page!.waitForSelector('.folder-select', { timeout: 5000 });
  const styles = await page!.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.info-row'));
    const select = document.querySelector('.folder-select') as HTMLElement | null;
    const tag = document.querySelector('.tag-input') as HTMLElement | null;
    const wrap = document.querySelector('.folder-select-wrap') as HTMLElement | null;
    const createdRow = rows.find((r) => r.textContent?.includes('已创建'));
    const folderRow = rows.find((r) => r.textContent?.includes('所属文件夹'));
    const tagRow = rows.find((r) => r.textContent?.trim().startsWith('标签'));
    const cs = (el: HTMLElement | null | undefined) => el ? getComputedStyle(el) : null;
    return {
      selectBg: cs(select)?.backgroundColor, tagBg: cs(tag)?.backgroundColor,
      selectAppearance: cs(select)?.appearance, selectAlign: cs(select)?.textAlign,
      selectColor: cs(select)?.color, createdColor: cs(createdRow?.querySelector('span:last-child') as HTMLElement)?.color,
      folderHeight: folderRow?.getBoundingClientRect().height || 0, createdHeight: createdRow?.getBoundingClientRect().height || 0,
      tagHeight: tagRow?.getBoundingClientRect().height || 0, wrapRight: wrap?.getBoundingClientRect().right || 0,
    };
  });
  assert.equal(styles.selectBg, 'rgba(0, 0, 0, 0)');
  assert.equal(styles.tagBg, 'rgba(0, 0, 0, 0)');
  assert.equal(styles.selectAppearance, 'none');
  assert.equal(styles.selectAlign, 'right');
  assert.equal(styles.selectColor, styles.createdColor);
  assert.ok(Math.abs(styles.folderHeight - styles.createdHeight) <= 1, `folder row height should match other rows: ${styles.folderHeight} vs ${styles.createdHeight}`);
  assert.ok(Math.abs(styles.tagHeight - styles.createdHeight) <= 1, `tag row height should match other rows: ${styles.tagHeight} vs ${styles.createdHeight}`);
  await context!.request.delete(base + '/api/documents/' + doc.id);
  await context!.request.delete(base + '/api/folders/' + folder.id);
});

test('image blocks open a lightbox with caption and close on Escape', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#4f8ff7"/></svg>';
  const svg2 = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#f06c9b"/></svg>';
  const url = 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  const url2 = 'data:image/svg+xml;utf8,' + encodeURIComponent(svg2);
  const doc = await createDoc('E2E 图片灯箱页', [
    { id: 'e2e-lb1', type: 'image', props: { url, caption: '灯箱测试图片', name: 'pixel.svg' }, children: [] },
    { id: 'e2e-lb2', type: 'image', props: { url: url2, caption: '第二张图片', name: 'second.svg' }, children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-visual-media', { timeout: 10000 });
  await page!.waitForTimeout(300);
  await page!.click('.editor-host .bn-visual-media');
  await page!.waitForTimeout(150);
  assert.equal(await page!.locator('.cw-lightbox').count(), 0, 'single click should not open the lightbox');
  await page!.dblclick('.editor-host .bn-visual-media');
  await page!.waitForSelector('.cw-lightbox', { timeout: 3000 });
  assert.match(await page!.locator('.cw-lightbox img').getAttribute('src') || '', /^data:image\/svg/);
  assert.equal(await page!.locator('.cw-lightbox-count').innerText(), '1 / 2');
  await page!.click('.cw-lightbox-nav.next');
  assert.equal(await page!.locator('.cw-lightbox-fields input').first().inputValue(), '第二张图片');
  await page!.keyboard.press('ArrowLeft');
  assert.equal(await page!.locator('.cw-lightbox-fields input').first().inputValue(), '灯箱测试图片');
  await page!.click('.cw-lightbox-tool[title="放大"]');
  await page!.waitForSelector('.cw-lightbox-image-wrap.zoomed', { timeout: 2000 });
  assert.equal(await page!.locator('.cw-lightbox-tool[title="还原大小"]').count(), 1);
  await page!.click('.cw-lightbox-tool[title="还原大小"]');
  assert.equal(await page!.locator('.cw-lightbox-tools a[download]').count(), 1);
  assert.equal(await page!.locator('.cw-lightbox-fields input').first().inputValue(), '灯箱测试图片');
  await page!.locator('.cw-lightbox-fields input').first().fill('修改后的说明');
  await page!.locator('.cw-lightbox-fields input').nth(1).fill('新的 alt');
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const lbBlock = saved.blocks.find((b: any) => b.id === 'e2e-lb1');
  assert.equal(lbBlock.props.caption, '修改后的说明');
  assert.equal(lbBlock.props.name, '新的 alt');
  await page!.keyboard.press('Escape');
  await page!.waitForSelector('.cw-lightbox', { state: 'hidden', timeout: 3000 });
  await page!.dblclick('.editor-host .bn-visual-media');
  await page!.waitForSelector('.cw-lightbox', { timeout: 3000 });
  await page!.click('.cw-lightbox', { position: { x: 10, y: 10 } });
  await page!.waitForSelector('.cw-lightbox', { state: 'hidden', timeout: 3000 });
});

test('code blocks expose copy and language actions on hover', async () => {
  const code = 'const answer = 42;';
  const doc = await createDoc('E2E 代码块菜单页', [
    { id: 'e2e-cb1', type: 'codeBlock', props: { language: 'javascript' }, content: [{ type: 'text', text: code, styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="codeBlock"]', { timeout: 10000 });
  await page!.waitForTimeout(300);
  await page!.hover('.editor-host .bn-block-content[data-content-type="codeBlock"]');
  await page!.waitForSelector('.cw-code-toolbar', { timeout: 3000 });
  await page!.click('.cw-code-more');
  await page!.waitForSelector('.cw-code-menu', { timeout: 3000 });
  await context!.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => {});
  await page!.click('.cw-code-menu-item:has-text("复制代码")');
  const clip = await page!.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  assert.equal(clip, code);
  assert.match(await page!.locator('.cw-code-menu-item:has-text("已复制代码")').innerText(), /已复制代码/);
  await page!.selectOption('.cw-code-language-select', 'python');
  await page!.waitForFunction(() => document.querySelector('.editor-host .bn-block-content[data-content-type="codeBlock"]')?.getAttribute('data-language') === 'python', undefined, { timeout: 3000 });
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const block = saved.blocks.find((b: any) => b.id === 'e2e-cb1');
  assert.equal(block.props.language, 'python');
  await page!.keyboard.press('Escape');
  await page!.waitForSelector('.cw-code-menu', { state: 'hidden', timeout: 3000 });
});

test('code blocks expose line numbers, labels, fullscreen and block actions', async () => {
  const code = 'const answer = 42;\nconsole.log(answer);';
  const doc = await createDoc('E2E 代码块装饰页', [
    { id: 'e2e-cb2', type: 'codeBlock', props: { language: 'javascript' }, content: [{ type: 'text', text: code, styles: {} }], children: [] },
    { id: 'e2e-cb3', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'after code', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="codeBlock"]', { timeout: 10000 });
  await page!.waitForFunction(() => document.querySelector('.cw-code-linenos')?.textContent === '1\n2', undefined, { timeout: 5000 });
  assert.equal((await page!.locator('.cw-code-caption').innerText()).trim(), 'JavaScript Code');
  const colors = await page!.evaluate(() => {
    const html = document.documentElement;
    const block = document.querySelector('.editor-host .bn-block-content[data-content-type="codeBlock"]')!;
    const kw = Array.from(block.querySelectorAll('code span')).find((s) => s.textContent === 'const')!;
    const prev = html.dataset.theme;
    const read = (theme: string) => { html.dataset.theme = theme; return { bg: getComputedStyle(block).backgroundColor, color: getComputedStyle(kw).color }; };
    const light = read('light'); const dark = read('dark');
    if (prev) html.dataset.theme = prev;
    return { light, dark };
  });
  assert.notEqual(colors.light.bg, colors.dark.bg);
  assert.notEqual(colors.light.color, colors.dark.color);
  const openCodeMenu = async () => {
    if (await page!.locator('.cw-code-menu').count()) await page!.keyboard.press('Escape');
    await page!.hover('.editor-host .bn-block-content[data-content-type="codeBlock"]');
    await page!.waitForSelector('.cw-code-toolbar', { timeout: 3000 });
    await page!.click('.cw-code-more');
    await page!.waitForSelector('.cw-code-menu', { timeout: 3000 });
  };
  await openCodeMenu();
  const menuText = await page!.locator('.cw-code-menu').innerText();
  for (const item of ['全屏模式', '在上方插入区块', '在下方插入区块', '复制代码', '复制区块链接', '删除']) assert.ok(menuText.includes(item), 'menu missing ' + item);
  await page!.click('.cw-code-menu-item:has-text("全屏模式")');
  await page!.waitForSelector('.cw-code-fs', { timeout: 3000 });
  assert.match(await page!.locator('.cw-code-fs-code').innerText(), /console\.log\(answer\)/);
  await page!.keyboard.press('Escape');
  await page!.waitForSelector('.cw-code-fs', { state: 'hidden', timeout: 3000 });
  await openCodeMenu();
  await page!.click('.cw-code-menu-item:has-text("在上方插入区块")');
  await page!.waitForFunction(() => document.querySelector('.bn-editor > .bn-block-group > .bn-block-outer .bn-block-content')?.getAttribute('data-content-type') === 'paragraph', undefined, { timeout: 3000 });
  await context!.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => {});
  await openCodeMenu();
  await page!.click('.cw-code-menu-item:has-text("复制区块链接")');
  const blockId = await page!.locator('.editor-host .bn-block-content[data-content-type="codeBlock"]').evaluate((el) => el.closest('.bn-block-outer')?.getAttribute('data-id') || '');
  const link = await page!.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  assert.ok(link.endsWith('#block-' + blockId), 'block link: ' + link);
  await page!.evaluate((hash) => { location.hash = hash; }, '#block-' + blockId);
  await page!.waitForSelector('.cw-block-linked-ring', { timeout: 3000 });
  await openCodeMenu();
  await page!.click('.cw-code-menu-item:has-text("删除")');
  await page!.waitForFunction(() => !document.querySelector('.editor-host .bn-block-content[data-content-type="codeBlock"]'), undefined, { timeout: 4000 });
  await page!.keyboard.press('Escape');
  await page!.evaluate(() => { history.replaceState({}, '', location.pathname); });
});

test('table insert picker creates the selected row and column count', async () => {
  const doc = await createDoc('E2E 表格尺寸页', [
    { id: 'e2e-tb1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'table here', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  await page!.click('button[title="插入"]');
  await page!.waitForSelector('.insert-tile', { timeout: 3000 });
  await page!.locator('.insert-tile[title="表格"]').first().click();
  await page!.waitForSelector('.cw-table-picker', { timeout: 3000 });
  await page!.click('.cw-table-picker-cell[aria-label="4 行 4 列"]');
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="table"]', { timeout: 5000 });
  const dims = await page!.evaluate(() => { const t = document.querySelector('.editor-host table'); return { rows: t?.rows.length || 0, cols: t?.rows[0]?.cells.length || 0 }; });
  assert.deepEqual(dims, { rows: 4, cols: 4 });
  await page!.waitForTimeout(1300);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const tableBlock = saved.blocks.find((b: any) => b.type === 'table');
  assert.equal(tableBlock?.content?.rows?.length, 4);
  assert.equal(tableBlock?.content?.rows?.[0]?.cells?.length, 4);
  await page!.keyboard.press('Escape');
});

test('insert panel image and file items upload and insert blocks', async () => {
  const doc = await createDoc('E2E 插入图片文件', [
    { id: 'e2e-ins1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'insert here', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(400);
  await page!.click('button[title="插入"]');
  await page!.waitForSelector('.insert-tile', { timeout: 3000 });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const chooserPromise = page!.waitForEvent('filechooser');
  await page!.locator('.insert-tile[title="图片"]').first().click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: png });
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="image"]', { timeout: 8000 });
  assert.match(await page!.locator('.editor-host .bn-block-content[data-content-type="image"] img').getAttribute('src') || '', /^\/uploads\//);
  const fileChooserPromise = page!.waitForEvent('filechooser');
  await page!.locator('.insert-tile[title="文件"]').first().click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="file"]', { timeout: 8000 });
  await page!.waitForTimeout(1300);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.ok(saved.blocks.some((b: any) => b.type === 'image' && String(b.props.url).startsWith('/uploads/')), 'image block saved');
  assert.ok(saved.blocks.some((b: any) => b.type === 'file' && b.props.name === 'note.txt'), 'file block saved');
  await page!.keyboard.press('Escape');
});

test('slash menu exposes custom blocks and inserts a math block', async () => {
  const doc = await createDoc('E2E 斜杠菜单自定义块', [
    { id: 'e2e-sl1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'slash here', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  const para = page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').first();
  await para.click(); await page!.keyboard.press('End'); await page!.keyboard.press('Enter'); await page!.keyboard.type('/');
  await page!.waitForSelector('.bn-suggestion-menu', { timeout: 3000 });
  const allText = await page!.locator('.bn-suggestion-menu').innerText();
  for (const item of ['提示块', '公式（TeX）', 'Mermaid 图表', '智能链接', '代码块']) assert.ok(allText.includes(item), 'slash menu missing ' + item);
  await page!.keyboard.type('math');
  await page!.waitForFunction(() => { const m = document.querySelector('.bn-suggestion-menu'); return !!m && !!m.textContent?.includes('公式（TeX）') && !m.textContent?.includes('代码块'); }, undefined, { timeout: 3000 });
  await page!.locator('.bn-suggestion-menu-item:has-text("公式（TeX）")').click();
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="math"]', { timeout: 5000 });
  await page!.keyboard.press('Escape');
});

test('slash menu filters default items and supports /4x4 table sizing', async () => {
  const doc = await createDoc('E2E 斜杠菜单建表', [
    { id: 'e2e-sl2', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'table slash', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  const para = page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').first();
  await para.click(); await page!.keyboard.press('End'); await page!.keyboard.press('Enter'); await page!.keyboard.type('/code');
  await page!.waitForSelector('.bn-suggestion-menu', { timeout: 3000 });
  await page!.waitForFunction(() => { const m = document.querySelector('.bn-suggestion-menu'); return !!m && !!m.textContent?.includes('代码块') && !m.textContent?.includes('标题'); }, undefined, { timeout: 3000 });
  await page!.keyboard.press('Escape');
  for (let i = 0; i < 5; i++) await page!.keyboard.press('Backspace');
  await page!.keyboard.type('/4x4');
  await page!.waitForSelector('.bn-suggestion-menu', { timeout: 3000 });
  await page!.waitForFunction(() => !!document.querySelector('.bn-suggestion-menu')?.textContent?.includes('创建 4 × 4 表格'), undefined, { timeout: 3000 });
  await page!.locator('.bn-suggestion-menu-item:has-text("创建 4 × 4 表格")').click();
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="table"]', { timeout: 5000 });
  const dims = await page!.evaluate(() => { const t = document.querySelector('.editor-host table'); return { rows: t?.rows.length || 0, cols: t?.rows[0]?.cells.length || 0 }; });
  assert.deepEqual(dims, { rows: 4, cols: 4 });
  await page!.waitForTimeout(1300);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const table = saved.blocks.find((b: any) => b.type === 'table');
  assert.equal(table?.content?.rows?.length, 4);
  assert.equal(table?.content?.rows?.[0]?.cells?.length, 4);
  await page!.keyboard.press('Escape');
});

test('table column handles resize and persist column widths', async () => {
  const doc = await createDoc('E2E 表格列宽', [
    { id: 'e2e-col1', type: 'table', content: { type: 'tableContent', rows: [{ cells: ['A', 'B'] }, { cells: ['C', 'D'] }] }, children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host table', { timeout: 10000 });
  await page!.locator('.editor-host table').scrollIntoViewIfNeeded();
  await page!.waitForSelector('.cw-table-col-handle', { timeout: 5000 });
  const before = await page!.evaluate(() => { const t = document.querySelector('.editor-host table'); return t ? Math.round(t.rows[0].cells[0].getBoundingClientRect().width) : 0; });
  const box = await page!.locator('.cw-table-col-handle').first().boundingBox();
  assert.ok(box, 'column handle box');
  const x = box!.x + box!.width / 2; const y = box!.y + Math.min(60, box!.height / 2);
  await page!.mouse.move(x, y); await page!.mouse.down(); await page!.mouse.move(x + 80, y, { steps: 6 }); await page!.mouse.up();
  await page!.waitForFunction((prev) => { const t = document.querySelector('.editor-host table'); return t ? t.rows[0].cells[0].getBoundingClientRect().width > prev + 40 : false; }, before, { timeout: 3000 });
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const tableBlock = saved.blocks.find((b: any) => b.type === 'table');
  assert.ok((tableBlock?.content?.columnWidths?.[0] || 0) > before + 40, 'column width saved: ' + JSON.stringify(tableBlock?.content?.columnWidths));
  assert.equal(tableBlock?.content?.rows?.length, 2);
  await page!.keyboard.press('Escape');
});

test('table cell context menu inserts and deletes rows and columns', async () => {
  const doc = await createDoc('E2E 表格右键菜单', [
    { id: 'e2e-ctx1', type: 'table', content: { type: 'tableContent', rows: [{ cells: ['A', 'B'] }, { cells: ['C', 'D'] }] }, children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host table', { timeout: 10000 });
  await page!.locator('.editor-host table').scrollIntoViewIfNeeded();
  await page!.waitForTimeout(300);
  const dims = () => page!.evaluate(() => { const t = document.querySelector('.editor-host table'); return { rows: t?.rows.length || 0, cols: t?.rows[0]?.cells.length || 0 }; });
  const openMenu = async () => { await page!.locator('.editor-host table td').first().click({ button: 'right' }); await page!.waitForSelector('.cw-table-ctx', { timeout: 3000 }); };
  await openMenu();
  assert.match(await page!.locator('.cw-table-ctx').innerText(), /在上方插入行/);
  await page!.locator('.cw-table-ctx button:has-text("在下方插入行")').click();
  await page!.waitForFunction(() => document.querySelector('.editor-host table')?.rows.length === 3, undefined, { timeout: 3000 });
  await openMenu();
  await page!.locator('.cw-table-ctx button:has-text("在右侧插入列")').click();
  await page!.waitForFunction(() => document.querySelector('.editor-host table')?.rows[0]?.cells.length === 3, undefined, { timeout: 3000 });
  await openMenu();
  await page!.locator('.cw-table-ctx button:has-text("删除行")').click();
  await page!.waitForFunction(() => document.querySelector('.editor-host table')?.rows.length === 2, undefined, { timeout: 3000 });
  await openMenu();
  await page!.locator('.cw-table-ctx button:has-text("删除列")').click();
  await page!.waitForFunction(() => document.querySelector('.editor-host table')?.rows[0]?.cells.length === 2, undefined, { timeout: 3000 });
  assert.deepEqual(await dims(), { rows: 2, cols: 2 });
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const tableBlock = saved.blocks.find((b: any) => b.type === 'table');
  assert.equal(tableBlock?.content?.rows?.length, 2);
  assert.equal(tableBlock?.content?.rows?.[0]?.cells?.length, 2);
  await page!.keyboard.press('Escape');
});

test('image groups drag to reorder blocks and persist the new order', async () => {
  const svg = (fill: string) => 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="90"><rect width="120" height="90" fill="' + fill + '"/></svg>');
  const doc = await createDoc('E2E 图片拖拽排序', [
    { id: 'e2e-img1', type: 'image', props: { url: svg('#f55'), name: 'one.svg' }, children: [] },
    { id: 'e2e-img2', type: 'image', props: { url: svg('#5f5'), name: 'two.svg' }, children: [] },
    { id: 'e2e-img3', type: 'image', props: { url: svg('#55f'), name: 'three.svg' }, children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-block-outer[data-cw-image-row]', { timeout: 10000 });
  await page!.waitForFunction(() => document.querySelectorAll('.editor-host .bn-block-outer[data-cw-image-row]').length === 3, undefined, { timeout: 5000 });
  await page!.waitForFunction(() => document.querySelector('.editor-host .bn-block-outer[data-cw-image-row] img')?.getAttribute('draggable') === 'true', undefined, { timeout: 3000 });
  const getOrder = () => page!.evaluate(() => Array.from(document.querySelectorAll('.editor-host .bn-block-outer[data-cw-image-row]')).map((el) => el.getAttribute('data-id')));
  const before = await getOrder();
  const outs = page!.locator('.editor-host .bn-block-outer[data-cw-image-row]');
  await page!.evaluate(() => document.querySelector('.editor-host .bn-block-outer[data-cw-image-row]')?.scrollIntoView({ block: 'center' }));
  await page!.waitForTimeout(350);
  const targetBox = await outs.nth(2).boundingBox();
  assert.ok(targetBox, 'image target box');
  await outs.first().locator('img').dragTo(outs.nth(2), { targetPosition: { x: Math.max(10, (targetBox?.width || 100) - 10), y: Math.min(60, (targetBox?.height || 100) / 2) } });
  await page!.waitForFunction(() => document.querySelectorAll('.editor-host .bn-block-outer[data-cw-image-row]').length === 3, undefined, { timeout: 3000 });
  await page!.waitForFunction((first) => document.querySelector('.editor-host .bn-block-outer[data-cw-image-row]')?.getAttribute('data-id') !== first, before[0], { timeout: 4000 });
  const after = await getOrder();
  assert.deepEqual(after, [before[1], before[2], before[0]]);
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.deepEqual(saved.blocks.filter((b: any) => b.type === 'image').map((b: any) => b.id), ['e2e-img2', 'e2e-img3', 'e2e-img1']);
  await page!.keyboard.press('Escape');
});

test('image groups keep aspect ratios in a justified row', async () => {
  const svg = (w: number, h: number, fill: string) => 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><rect width="' + w + '" height="' + h + '" fill="' + fill + '"/></svg>');
  const doc = await createDoc('E2E 图片比例排版', [
    { id: 'e2e-arl1', type: 'image', props: { url: svg(200, 100, '#f66'), name: 'wide.svg' }, children: [] },
    { id: 'e2e-arl2', type: 'image', props: { url: svg(100, 100, '#6f6'), name: 'square.svg' }, children: [] },
    { id: 'e2e-arl3', type: 'image', props: { url: svg(100, 200, '#66f'), name: 'tall.svg' }, children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-block-outer[data-cw-image-row]', { timeout: 10000 });
  await page!.waitForFunction(() => { const os = Array.from(document.querySelectorAll('.editor-host .bn-block-outer[data-cw-image-row]')); return os.length === 3 && os.every((o) => { const img = o.querySelector('img.bn-visual-media') as HTMLImageElement | null; return !!img && img.complete && img.naturalWidth > 0 && !!(o as HTMLElement).style.width; }); }, undefined, { timeout: 5000 });
  await page!.waitForTimeout(300);
  const layout = await page!.evaluate(() => {
    const outers = Array.from(document.querySelectorAll('.editor-host .bn-block-outer[data-cw-image-row]'));
    const g = outers[0]?.parentElement;
    const rects = outers.map((o) => {
      const r = o.getBoundingClientRect();
      const img = o.querySelector('img.bn-visual-media') as HTMLImageElement;
      const ir = img.getBoundingClientRect();
      return { top: r.top, width: r.width, natural: img.naturalWidth / img.naturalHeight, rendered: ir.width / ir.height };
    });
    return { rects, groupWidth: g ? g.getBoundingClientRect().width : 0 };
  });
  const tops = layout.rects.map((r) => Math.round(r.top));
  assert.equal(new Set(tops).size, 1, 'images share one row');
  for (const r of layout.rects) assert.ok(Math.abs(r.natural - r.rendered) < 0.08, 'aspect ratio preserved: ' + JSON.stringify({ natural: r.natural, rendered: r.rendered }));
  const widths = layout.rects.map((r) => r.width);
  assert.ok(widths[0] > widths[1] && widths[1] > widths[2], 'width follows aspect ratio: ' + widths.join(','));
  const total = widths.reduce((a, b) => a + b, 0) + 8 * (widths.length - 1);
  assert.ok(Math.abs(total - layout.groupWidth) < 5, 'row fills available width: ' + total + ' vs ' + layout.groupWidth);
  await page!.keyboard.press('Escape');
});

test('code blocks can override the theme per block and persist it', async () => {
  const doc = await createDoc('E2E 代码块主题', [
    { id: 'e2e-ct1', type: 'codeBlock', props: { language: 'javascript' }, content: [{ type: 'text', text: 'const answer = 42;', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="codeBlock"]', { timeout: 10000 });
  await page!.waitForSelector('.cw-code-linenos', { timeout: 5000 }).catch(() => {});
  await page!.waitForTimeout(500);
  await page!.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  const before = await page!.evaluate(() => { const c = document.querySelector('.editor-host .bn-block-content[data-content-type="codeBlock"]')!; const kw = Array.from(c.querySelectorAll('code span')).find((s) => s.textContent === 'const')!; return { bg: getComputedStyle(c).backgroundColor, color: getComputedStyle(kw).color }; });
  await page!.hover('.editor-host .bn-block-content[data-content-type="codeBlock"]');
  await page!.waitForSelector('.cw-code-toolbar', { timeout: 3000 });
  await page!.click('.cw-code-more');
  await page!.waitForSelector('.cw-code-menu', { timeout: 3000 });
  assert.equal(await page!.locator('.cw-code-theme-select').inputValue(), 'auto');
  await page!.selectOption('.cw-code-theme-select', 'light');
  await page!.waitForFunction(() => document.querySelector('.editor-host .bn-block-outer[data-cw-code-theme="light"]') && getComputedStyle(document.querySelector('.editor-host .bn-block-content[data-content-type="codeBlock"]')!).backgroundColor === 'rgb(246, 245, 243)' && getComputedStyle(document.querySelector('.cw-code-linenos')!).backgroundColor === 'rgb(246, 245, 243)', undefined, { timeout: 3000 });
  const after = await page!.evaluate(() => { const c = document.querySelector('.editor-host .bn-block-content[data-content-type="codeBlock"]')!; const kw = Array.from(c.querySelectorAll('code span')).find((s) => s.textContent === 'const')!; return { bg: getComputedStyle(c).backgroundColor, color: getComputedStyle(kw).color, gutterBg: getComputedStyle(document.querySelector('.cw-code-linenos')!).backgroundColor }; });
  assert.notEqual(before.bg, after.bg);
  assert.notEqual(before.color, after.color);
  assert.equal(after.bg, 'rgb(246, 245, 243)');
  assert.equal(after.gutterBg, 'rgb(246, 245, 243)');
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.blocks.find((b: any) => b.id === 'e2e-ct1').props.theme, 'light');
  await page!.keyboard.press('Escape');
  await page!.reload();
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="codeBlock"]', { timeout: 10000 });
  await page!.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page!.waitForFunction(() => document.querySelector('.editor-host .bn-block-outer[data-cw-code-theme="light"]') && getComputedStyle(document.querySelector('.editor-host .bn-block-content[data-content-type="codeBlock"]')!).backgroundColor === 'rgb(246, 245, 243)', undefined, { timeout: 4000 });
  await page!.waitForTimeout(200);
  const afterReloadBg = await page!.evaluate(() => getComputedStyle(document.querySelector('.editor-host .bn-block-content[data-content-type="codeBlock"]')!).backgroundColor);
  assert.equal(afterReloadBg, 'rgb(246, 245, 243)');
});

test('page breaks insert from the panel, slash menu and HTML export', async () => {
  const doc = await createDoc('E2E 分页符', [
    { id: 'e2e-pb1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'before break', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  await page!.click('button[title="插入"]');
  await page!.waitForSelector('.insert-tile', { timeout: 3000 });
  await page!.locator('.insert-tile[title="分页符"]').first().click();
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="pageBreak"]', { timeout: 5000 });
  const para = page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').first();
  await para.click(); await page!.keyboard.press('End'); await page!.keyboard.press('Enter'); await page!.keyboard.type('/page');
  await page!.waitForSelector('.bn-suggestion-menu', { timeout: 3000 });
  await page!.waitForFunction(() => !!document.querySelector('.bn-suggestion-menu')?.textContent?.includes('分页符'), undefined, { timeout: 3000 });
  await page!.locator('.bn-suggestion-menu-item:has-text("分页符")').first().click();
  await page!.waitForFunction(() => document.querySelectorAll('.editor-host .bn-block-content[data-content-type="pageBreak"]').length >= 2, undefined, { timeout: 3000 });
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.ok(saved.blocks.filter((b: any) => b.type === 'pageBreak').length >= 2, 'page breaks saved');
  const exportRes = await context!.request.get(base + '/api/documents/' + doc.id + '/export/html');
  const html = await exportRes.text();
  assert.ok(html.includes('class="page-break"'), 'page break markup in HTML export');
  assert.ok(html.includes('page-break-after: always'), 'page break CSS in HTML export');
  await page!.keyboard.press('Escape');
});

test('table cells merge from the selection capsule and split from the context menu', async () => {
  const doc = await createDoc('E2E 表格合并拆分', [
    { id: 'e2e-ms1', type: 'table', content: { type: 'tableContent', rows: [{ cells: ['A', 'B'] }, { cells: ['C', 'D'] }] }, children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host table', { timeout: 10000 });
  await page!.locator('.editor-host table').scrollIntoViewIfNeeded();
  await page!.waitForTimeout(300);
  const cells = page!.locator('.editor-host table td');
  const b1 = await cells.nth(0).boundingBox(); const b2 = await cells.nth(1).boundingBox();
  assert.ok(b1 && b2, 'cell boxes');
  await page!.mouse.click(b1!.x + b1!.width / 2, b1!.y + b1!.height / 2);
  await page!.keyboard.down('Shift');
  await page!.mouse.click(b2!.x + b2!.width / 2, b2!.y + b2!.height / 2);
  await page!.keyboard.up('Shift');
  await page!.waitForSelector('.sel-table-merge', { timeout: 3000 });
  await page!.click('.sel-table-merge');
  await page!.waitForSelector('.editor-host table td[colspan="2"]', { timeout: 3000 });
  const merged = page!.locator('.editor-host table td[colspan="2"]').first();
  await merged.click({ button: 'right' });
  await page!.waitForSelector('.cw-table-ctx', { timeout: 3000 });
  assert.match(await page!.locator('.cw-table-ctx').innerText(), /拆分单元格/);
  await page!.locator('.cw-table-ctx button:has-text("拆分单元格")').click();
  await page!.waitForFunction(() => !document.querySelector('.editor-host table td[colspan="2"]'), undefined, { timeout: 3000 });
  const dims = await page!.evaluate(() => { const t = document.querySelector('.editor-host table'); return { rows: t?.rows.length || 0, cols: t?.rows[0]?.cells.length || 0 }; });
  assert.deepEqual(dims, { rows: 2, cols: 2 });
  await page!.keyboard.press('Escape');
});

test('generic block context menu inserts and deletes paragraphs', async () => {
  const doc = await createDoc('E2E 块级右键菜单', [
    { id: 'e2e-bm1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'one', styles: {} }], children: [] },
    { id: 'e2e-bm2', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'two', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  const paraCount = () => page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"]').count();
  assert.equal(await paraCount(), 2);
  const first = page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').first();
  await first.click({ button: 'right' });
  await page!.waitForSelector('.cw-block-ctx', { timeout: 3000 });
  const menuText = await page!.locator('.cw-block-ctx').innerText();
  for (const item of ['在上方插入段落', '在下方插入段落', '上移', '下移', '删除']) assert.ok(menuText.includes(item), 'menu missing ' + item);
  await page!.locator('.cw-block-ctx button:has-text("在下方插入段落")').click();
  await page!.waitForFunction(() => document.querySelectorAll('.editor-host .bn-block-content[data-content-type="paragraph"]').length === 3, undefined, { timeout: 3000 });
  await first.click({ button: 'right' });
  await page!.waitForSelector('.cw-block-ctx', { timeout: 3000 });
  await page!.locator('.cw-block-ctx button:has-text("删除")').click();
  await page!.waitForFunction(() => document.querySelectorAll('.editor-host .bn-block-content[data-content-type="paragraph"]').length === 2, undefined, { timeout: 3000 });
  await page!.keyboard.press('Escape');
});

test('caption block inserts from the panel and exports with caption styling', async () => {
  const doc = await createDoc('E2E 说明样式', [
    { id: 'e2e-cap0', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'intro', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  await page!.click('button[title="插入"]');
  await page!.waitForSelector('.insert-tile', { timeout: 3000 });
  await page!.locator('.insert-tile[title="说明"]').first().click();
  await page!.waitForSelector('.editor-host .cw-caption', { timeout: 5000 });
  await page!.locator('.editor-host .cw-caption').first().click();
  await page!.keyboard.type('这是说明文字');
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const caption = saved.blocks.find((b: any) => b.type === 'caption');
  assert.ok(caption, 'caption block saved');
  assert.match(JSON.stringify(caption.content), /这是说明文字/);
  const exportRes = await context!.request.get(base + '/api/documents/' + doc.id + '/export/html');
  const html = await exportRes.text();
  assert.ok(html.includes('class="caption"'), 'caption markup in HTML export');
  await page!.keyboard.press('Escape');
});

test('bookmark cards show and persist an author row from link preview', async () => {
  const doc = await createDoc('E2E 书签作者', [
    { id: 'e2e-bma1', type: 'bookmark', props: { url: '', title: '', description: '', image: '', favicon: '', siteName: '', author: '' }, children: [] },
  ]);
  await page!.route('**/api/link-preview*', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ url: 'https://example.com/post', title: '示例文章', description: '这是一段描述', image: '', favicon: '', siteName: 'Example', author: 'Ada Lovelace' }) }));
  try {
    await page!.goto(base + '/doc/' + doc.id);
    await page!.waitForSelector('.editor-host .cw-bookmark-url', { timeout: 10000 });
    await page!.fill('.editor-host .cw-bookmark-url', 'https://example.com/post');
    await page!.click('.editor-host .cw-bookmark-form .cw-small-btn');
    await page!.waitForSelector('.editor-host .cw-bookmark-author', { timeout: 5000 });
    assert.match(await page!.locator('.editor-host .cw-bookmark-author').innerText(), /Ada Lovelace/);
    await page!.waitForTimeout(1400);
    const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
    const bookmark = saved.blocks.find((b: any) => b.id === 'e2e-bma1');
    assert.equal(bookmark?.props?.author, 'Ada Lovelace');
    assert.equal(bookmark?.props?.title, '示例文章');
  } finally {
    await page!.unroute('**/api/link-preview*');
  }
});

test('code language aliases highlight and unknown languages are marked', async () => {
  const doc = await createDoc('E2E 代码块语言别名', [
    { id: 'e2e-lang1', type: 'codeBlock', props: { language: 'js' }, content: [{ type: 'text', text: 'const answer = 42;', styles: {} }], children: [] },
    { id: 'e2e-lang2', type: 'codeBlock', props: { language: 'foo' }, content: [{ type: 'text', text: 'print("x")', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="codeBlock"]', { timeout: 10000 });
  await page!.waitForFunction(() => { const first = document.querySelector('.editor-host .bn-block-content[data-content-type="codeBlock"]'); return !!first?.querySelector('code span') && (first.querySelector('code')?.textContent || '').includes('const'); }, undefined, { timeout: 5000 });
  const blocks = page!.locator('.editor-host .bn-block-content[data-content-type="codeBlock"]');
  await blocks.nth(0).scrollIntoViewIfNeeded();
  await page!.waitForFunction(() => document.querySelectorAll('.cw-code-caption').length >= 1, undefined, { timeout: 3000 });
  assert.equal(await page!.locator('.cw-code-caption').first().innerText(), 'JavaScript Code');
  const openMenu = async (index: number) => {
    const b = blocks.nth(index);
    await b.scrollIntoViewIfNeeded();
    await b.hover();
    await page!.waitForSelector('.cw-code-toolbar', { timeout: 3000 });
    await page!.click('.cw-code-more');
    await page!.waitForSelector('.cw-code-menu', { timeout: 3000 });
  };
  await openMenu(0);
  assert.equal(await page!.locator('.cw-code-language-select').inputValue(), 'javascript');
  await page!.keyboard.press('Escape');
  await page!.waitForSelector('.cw-code-menu', { state: 'hidden', timeout: 3000 });
  await openMenu(1);
  assert.equal(await page!.locator('.cw-code-language-select').inputValue(), 'foo');
  const optionTexts = await page!.locator('.cw-code-language-select option').allInnerTexts();
  assert.ok(optionTexts.some((text) => text.includes('foo（未支持）')), 'unsupported option label');
  await page!.selectOption('.cw-code-language-select', 'python');
  await page!.waitForFunction(() => document.querySelectorAll('.editor-host .bn-block-content[data-content-type="codeBlock"]')[1]?.getAttribute('data-language') === 'python', undefined, { timeout: 3000 });
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.blocks.find((b: any) => b.id === 'e2e-lang2').props.language, 'python');
  await page!.keyboard.press('Escape');
});

test('table handles and column resizers expose accessible labels', async () => {
  const doc = await createDoc('E2E 表格可访问性', [
    { id: 'e2e-a11y1', type: 'table', content: { type: 'tableContent', rows: [{ cells: ['A', 'B'] }, { cells: ['C', 'D'] }] }, children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host table', { timeout: 10000 });
  await page!.locator('.editor-host table').scrollIntoViewIfNeeded();
  await page!.waitForTimeout(300);
  await page!.locator('.editor-host table td').first().hover();
  await page!.waitForSelector('.bn-table-handle', { timeout: 3000 });
  await page!.waitForFunction(() => Array.from(document.querySelectorAll('.bn-table-handle')).every((el) => el.hasAttribute('aria-label')), undefined, { timeout: 3000 });
  const labels = await page!.locator('.bn-table-handle').evaluateAll((els) => els.map((el) => el.getAttribute('aria-label')));
  assert.ok(labels.includes('行操作菜单'), 'row handle label: ' + labels.join(','));
  assert.ok(labels.includes('列操作菜单'), 'column handle label: ' + labels.join(','));
  await page!.waitForSelector('.cw-table-col-handle', { timeout: 3000 });
  assert.equal(await page!.locator('.cw-table-col-handle').first().getAttribute('aria-label'), '调整第 1 列宽度');
  assert.equal(await page!.locator('.cw-table-col-handle').first().getAttribute('role'), 'separator');
  await page!.keyboard.press('Escape');
});

test('dark theme pages keep table text readable', async () => {
  const prevTheme = await page!.evaluate(() => localStorage.getItem('cw-theme'));
  const doc = await createDoc('E2E 深色表格页', [
    { id: 'e2e-darktable1', type: 'table', content: { type: 'tableContent', rows: [{ cells: ['A', 'B'] }, { cells: ['C', 'D'] }] }, children: [] },
  ], { pageStyle: { 'page-bg': '#161616', 'doc-color': '#1f1f1f', 'text-color': '#e8e8e8' } });
  try {
    await page!.evaluate(() => localStorage.setItem('cw-theme', 'dark'));
    await page!.goto(base + '/doc/' + doc.id);
    await page!.reload();
    await page!.waitForSelector('.editor-host table', { timeout: 10000 });
    await page!.locator('.editor-host table').scrollIntoViewIfNeeded();
    await page!.waitForTimeout(300);
    const colors = await page!.evaluate(() => {
      const pageEl = document.querySelector('.doc-page');
      let bgEl: Element | null = pageEl;
      let bg = pageEl ? getComputedStyle(pageEl).backgroundColor : '';
      while (bgEl && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) { bgEl = bgEl.parentElement; bg = bgEl ? getComputedStyle(bgEl).backgroundColor : ''; }
      const td = document.querySelector('.editor-host table td');
      const textEl = td?.querySelector('p, .bn-inline-content') || td;
      const parse = (c: string) => { const m = c.match(/\d+(\.\d+)?/g) || []; const n = m.slice(0, 3).map(Number); return n.length === 3 ? n : null; };
      const lum = (rgb: number[] | null) => rgb ? rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722 : null;
      const fg = textEl ? getComputedStyle(textEl).color : '';
      return { theme: document.documentElement.dataset.theme, themePage: !!pageEl?.classList.contains('theme-page'), bg, fg, bgLum: lum(parse(bg)), fgLum: lum(parse(fg)) };
    });
    console.log('DARK_TABLE', JSON.stringify(colors));
    assert.equal(colors.theme, 'dark');
    assert.ok(colors.themePage, 'dark page style');
    assert.ok(colors.bgLum !== null && colors.bgLum < 100, 'dark page background: ' + colors.bg);
    assert.ok(colors.fgLum !== null && colors.fgLum > 150, 'light table text: ' + colors.fg);
  } finally {
    await page!.evaluate((v) => { if (v === null) localStorage.removeItem('cw-theme'); else localStorage.setItem('cw-theme', v); }, prevTheme);
  }
});

test('math and Mermaid blocks show explicit error states', async () => {
  const doc = await createDoc('E2E 公式错误态', [
    { id: 'e2e-mathbad', type: 'math', content: '\\frac{', children: [] },
    { id: 'e2e-mermaidbad', type: 'mermaid', content: 'not a diagram', children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .cw-math-error', { timeout: 8000 });
  assert.match(await page!.locator('.editor-host .cw-math-error').innerText(), /公式错误/);
  await page!.waitForSelector('.editor-host .cw-mermaid-preview .cw-error', { timeout: 8000 });
  assert.match(await page!.locator('.editor-host .cw-mermaid-preview .cw-error').innerText(), /Mermaid 语法错误/);
});

test('Mermaid previews use a light card on dark theme pages', async () => {
  const prevTheme = await page!.evaluate(() => localStorage.getItem('cw-theme'));
  const doc = await createDoc('E2E 深色 Mermaid 页', [
    { id: 'e2e-darkmermaid', type: 'mermaid', content: 'graph TD\n  A-->B', children: [] },
  ], { pageStyle: { 'page-bg': '#161616', 'doc-color': '#1f1f1f', 'text-color': '#e8e8e8' } });
  try {
    await page!.evaluate(() => localStorage.setItem('cw-theme', 'dark'));
    await page!.goto(base + '/doc/' + doc.id);
    await page!.reload();
    await page!.waitForSelector('.editor-host .cw-mermaid-svg', { timeout: 10000 });
    const bg = await page!.locator('.editor-host .cw-mermaid-svg').evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(bg, 'rgb(255, 255, 255)');
    assert.equal(await page!.locator('.editor-host .cw-mermaid-preview .cw-error').count(), 0);
  } finally {
    await page!.evaluate((v) => { if (v === null) localStorage.removeItem('cw-theme'); else localStorage.setItem('cw-theme', v); }, prevTheme);
  }
});

test('block context menu copies text and duplicates a block', async () => {
  const doc = await createDoc('E2E 块菜单复制', [
    { id: 'e2e-copyblk', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'hello block', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  await context!.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => {});
  const first = page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').first();
  await first.click({ button: 'right' });
  await page!.waitForSelector('.cw-block-ctx', { timeout: 3000 });
  const text = await page!.locator('.cw-block-ctx').innerText();
  for (const item of ['复制文本', '复制块链接', '创建副本']) assert.ok(text.includes(item), 'menu missing ' + item);
  await page!.locator('.cw-block-ctx button:has-text("复制文本")').click();
  const clip = await page!.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  assert.equal(clip, 'hello block');
  await page!.waitForSelector('.cw-block-ctx button:has-text("已复制文本")', { timeout: 2000 });
  await page!.locator('.cw-block-ctx button:has-text("创建副本")').click();
  await page!.waitForFunction(() => document.querySelectorAll('.editor-host .bn-block-content[data-content-type="paragraph"]').length === 2, undefined, { timeout: 3000 });
  const texts = await page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').allInnerTexts();
  assert.deepEqual(texts.map((t) => t.trim()), ['hello block', 'hello block']);
  await page!.keyboard.press('Escape');
});

test('single image blocks resize with handles and persist previewWidth', async () => {
  const svg = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#4f8ff7"/></svg>');
  const doc = await createDoc('E2E 单图缩放', [{ id: 'e2e-imgresize', type: 'image', props: { url: svg, name: 'photo.svg', caption: '' }, children: [] }]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-visual-media', { timeout: 10000 });
  const img = page!.locator('.editor-host .bn-visual-media').first();
  await img.scrollIntoViewIfNeeded(); await page!.waitForTimeout(300);
  await img.hover();
  await page!.waitForFunction(() => Array.from(document.querySelectorAll('.editor-host .bn-resize-handle')).some((el) => getComputedStyle(el).display !== 'none'), undefined, { timeout: 3000 });
  const handles = await page!.locator('.editor-host .bn-resize-handle').evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, display: getComputedStyle(el).display }; }).filter((h) => h.display !== 'none'));
  const right = handles.sort((a, b) => b.x - a.x)[0];
  assert.ok(right, 'right resize handle');
  const beforeWidth = await img.evaluate((el) => el.getBoundingClientRect().width);
  await page!.mouse.move(right.x, right.y); await page!.mouse.down(); await page!.mouse.move(right.x - 60, right.y, { steps: 6 }); await page!.mouse.up();
  await page!.waitForFunction((prev) => { const im = document.querySelector('.editor-host .bn-visual-media'); return im ? im.getBoundingClientRect().width < prev - 30 : false; }, beforeWidth, { timeout: 3000 });
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const savedWidth = saved.blocks.find((b: any) => b.id === 'e2e-imgresize')?.props?.previewWidth;
  assert.ok(typeof savedWidth === 'number' && savedWidth > 0 && savedWidth < beforeWidth, 'previewWidth persisted: ' + savedWidth + ' before ' + beforeWidth);
});

test('block context menu converts a paragraph into a heading', async () => {
  const doc = await createDoc('E2E 块转换', [
    { id: 'e2e-conv1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'convert me', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  const first = page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').first();
  await first.click({ button: 'right' });
  await page!.waitForSelector('.cw-block-ctx', { timeout: 3000 });
  await page!.locator('.cw-block-ctx button:has-text("转换为…")').click();
  await page!.waitForSelector('.cw-block-ctx-title', { timeout: 2000 });
  assert.match(await page!.locator('.cw-block-ctx').innerText(), /标题 1/);
  await page!.locator('.cw-block-ctx button:has-text("标题 1")').click();
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="heading"]', { timeout: 3000 });
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const block = saved.blocks.find((b: any) => b.id === 'e2e-conv1');
  assert.equal(block?.type, 'heading');
  assert.equal(block?.props?.level, 1);
  assert.match(JSON.stringify(block?.content), /convert me/);
  await page!.keyboard.press('Escape');
});

test('continuous image groups over four images wrap into justified rows', async () => {
  const svg = (fill: string) => 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="' + fill + '"/></svg>');
  const doc = await createDoc('E2E 多图分行', [
    { id: 'e2e-many1', type: 'image', props: { url: svg('#f66'), name: '1.svg' }, children: [] },
    { id: 'e2e-many2', type: 'image', props: { url: svg('#f99'), name: '2.svg' }, children: [] },
    { id: 'e2e-many3', type: 'image', props: { url: svg('#6c6'), name: '3.svg' }, children: [] },
    { id: 'e2e-many4', type: 'image', props: { url: svg('#6cc'), name: '4.svg' }, children: [] },
    { id: 'e2e-many5', type: 'image', props: { url: svg('#66f'), name: '5.svg' }, children: [] },
    { id: 'e2e-many6', type: 'image', props: { url: svg('#c6f'), name: '6.svg' }, children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-block-outer[data-cw-image-row]', { timeout: 10000 });
  await page!.waitForFunction(() => { const os = Array.from(document.querySelectorAll('.editor-host .bn-block-outer[data-cw-image-row]')); return os.length === 6 && os.every((o) => { const img = o.querySelector('img.bn-visual-media') as HTMLImageElement | null; return !!img && img.complete && img.naturalWidth > 0 && !!(o as HTMLElement).style.width; }); }, undefined, { timeout: 5000 });
  await page!.waitForTimeout(300);
  const layout = await page!.evaluate(() => {
    const outers = Array.from(document.querySelectorAll('.editor-host .bn-block-outer[data-cw-image-row]'));
    const groupWidth = outers[0]?.parentElement ? outers[0].parentElement.getBoundingClientRect().width : 0;
    return { groupWidth, rows: outers.map((o) => { const r = o.getBoundingClientRect(); const img = o.querySelector('img.bn-visual-media') as HTMLImageElement; const ir = img.getBoundingClientRect(); return { top: r.top, width: r.width, natural: img.naturalWidth / img.naturalHeight, rendered: ir.width / ir.height }; }) };
  });
  assert.equal(layout.rows.length, 6);
  const tops = layout.rows.map((r) => Math.round(r.top));
  assert.equal(new Set(tops.slice(0, 4)).size, 1, 'first four images share a row: ' + tops.join(','));
  assert.equal(new Set(tops.slice(4)).size, 1, 'last two images share a row: ' + tops.slice(4).join(','));
  assert.ok(tops[4] > tops[0], 'second row starts below first ' + tops.join(','));
  for (const r of layout.rows) assert.ok(Math.abs(r.natural - r.rendered) < 0.08, 'aspect ratio preserved');
  const firstRowTotal = layout.rows.slice(0, 4).reduce((sum, r) => sum + r.width, 0) + 24;
  const secondRowTotal = layout.rows.slice(4).reduce((sum, r) => sum + r.width, 0) + 8;
  assert.ok(Math.abs(firstRowTotal - layout.groupWidth) < 5, 'first row fills width');
  assert.ok(Math.abs(secondRowTotal - layout.groupWidth) < 5, 'second row fills width');
});

test('block context menu copies and cuts blocks as markdown', async () => {
  const doc = await createDoc('E2E 块复制剪切', [
    { id: 'e2e-cut1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'cut me', styles: {} }], children: [] },
    { id: 'e2e-cut2', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'stay here', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  await context!.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => {});
  const first = page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').first();
  await first.click({ button: 'right' });
  await page!.waitForSelector('.cw-block-ctx', { timeout: 3000 });
  const menu = page!.locator('.cw-block-ctx');
  assert.ok((await menu.innerText()).includes('剪切块'));
  await page!.getByRole('button', { name: '复制块', exact: true }).click();
  await page!.getByRole('button', { name: '已复制块', exact: true }).waitFor({ timeout: 2000 });
  const clip1 = await page!.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  assert.match(clip1, /cut me/);
  await page!.getByRole('button', { name: '剪切块', exact: true }).click();
  await page!.waitForFunction(() => document.querySelectorAll('.editor-host .bn-block-content[data-content-type="paragraph"]').length === 1, undefined, { timeout: 3000 });
  const clip2 = await page!.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  assert.match(clip2, /cut me/);
  const remaining = await page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').allInnerTexts();
  assert.deepEqual(remaining.map((t) => t.trim()), ['stay here']);
  await page!.keyboard.press('Escape');
});

test('code blocks can schedule and fire an in-app reminder', async () => {
  const doc = await createDoc('E2E 代码块提醒', [{ id: 'e2e-rem1', type: 'codeBlock', props: { language: 'javascript' }, content: [{ type: 'text', text: 'const reminder = 1;', styles: {} }], children: [] }]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="codeBlock"]', { timeout: 10000 });
  await page!.waitForTimeout(400);
  const block = page!.locator('.editor-host .bn-block-content[data-content-type="codeBlock"]').first();
  await block.hover(); await page!.waitForSelector('.cw-code-toolbar', { timeout: 3000 });
  await page!.click('.cw-code-more'); await page!.waitForSelector('.cw-code-menu', { timeout: 3000 });
  await page!.getByRole('button', { name: '提醒我…', exact: true }).click();
  await page!.waitForSelector('.cw-reminder-panel', { timeout: 3000 });
  const value = await page!.evaluate(() => { const d = new Date(Date.now() + 6000); const pad = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; });
  await page!.fill('.cw-reminder-panel input[type="datetime-local"]', value);
  await page!.click('.cw-reminder-save');
  await page!.waitForSelector('.cw-reminder-panel', { state: 'hidden', timeout: 3000 });
  await page!.waitForTimeout(900);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.ok(saved.blocks.find((b: any) => b.id === 'e2e-rem1').props.reminder, 'reminder saved');
  await page!.waitForSelector('.cw-reminder-alert', { timeout: 12000 });
  const alertText = await page!.locator('.cw-reminder-alert').innerText();
  assert.match(alertText, /提醒/);
  assert.match(alertText, /JavaScript Code/);
  await page!.waitForTimeout(1500);
  const after = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(after.blocks.find((b: any) => b.id === 'e2e-rem1').props.reminder, '');
  await page!.locator('.cw-reminder-alert button').click();
  await page!.waitForSelector('.cw-reminder-alert', { state: 'hidden', timeout: 2000 });
});

test('math and Mermaid blocks toggle between source and preview', async () => {
  const doc = await createDoc('E2E 公式预览切换', [
    { id: 'e2e-togglemath', type: 'math', content: 'E = mc^2', children: [] },
    { id: 'e2e-togglemermaid', type: 'mermaid', content: 'graph TD\n  A-->B', children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .cw-math-preview .katex', { timeout: 10000 });
  await page!.waitForSelector('.editor-host .cw-mermaid-svg', { timeout: 10000 });
  const displayOf = (selector: string) => page!.locator(selector).evaluate((el) => getComputedStyle(el).display);
  assert.equal(await displayOf('.editor-host .cw-math .cw-math-source'), 'none');
  assert.equal(await displayOf('.editor-host .cw-mermaid .cw-mermaid-source'), 'none');
  assert.match(await page!.locator('.editor-host .cw-math .cw-diagram-toggle').innerText(), /编辑源码/);
  await page!.locator('.editor-host .cw-math .cw-diagram-toggle').click();
  assert.equal(await displayOf('.editor-host .cw-math .cw-math-source'), 'block');
  assert.equal(await page!.locator('.editor-host .cw-math .cw-math-preview').count(), 0);
  assert.match(await page!.locator('.editor-host .cw-math .cw-diagram-toggle').innerText(), /^预览$/);
  await page!.locator('.editor-host .cw-math .cw-diagram-toggle').click();
  await page!.waitForSelector('.editor-host .cw-math-preview .katex', { timeout: 3000 });
  assert.equal(await displayOf('.editor-host .cw-math .cw-math-source'), 'none');
  await page!.locator('.editor-host .cw-mermaid .cw-diagram-toggle').click();
  assert.equal(await displayOf('.editor-host .cw-mermaid .cw-mermaid-source'), 'block');
  assert.equal(await page!.locator('.editor-host .cw-mermaid .cw-mermaid-preview').count(), 0);
  await page!.locator('.editor-host .cw-mermaid .cw-diagram-toggle').click();
  await page!.waitForSelector('.editor-host .cw-mermaid-svg', { timeout: 10000 });
  assert.equal(await displayOf('.editor-host .cw-mermaid .cw-mermaid-source'), 'none');
});

test('single image blocks support preset ratios and crop position', async () => {
  const svg = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="#e66"/></svg>');
  const doc = await createDoc('E2E 图片裁剪比例', [
    { id: 'e2e-cropimg', type: 'image', props: { url: svg, name: 'crop.svg' }, children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-visual-media', { timeout: 10000 });
  await page!.waitForTimeout(400);
  await page!.locator('.editor-host .bn-visual-media').first().click({ button: 'right' });
  await page!.waitForSelector('.cw-block-ctx', { timeout: 3000 });
  await page!.locator('.cw-block-ctx button:has-text("比例与裁剪…")').click();
  await page!.waitForSelector('.cw-block-ctx-crop', { timeout: 2000 });
  await page!.locator('.cw-block-ctx-crop button:has-text("1:1")').click();
  await page!.waitForTimeout(200);
  const box = await page!.locator('.editor-host .bn-block-outer[data-id="e2e-cropimg"] .bn-file-block-content-wrapper').evaluate((el) => { const r = el.getBoundingClientRect(); return { width: r.width, height: r.height }; });
  assert.ok(box.width > 50 && box.height > 50, 'crop box has size');
  assert.ok(Math.abs(box.width / box.height - 1) < 0.05, '1:1 ratio applied: ' + JSON.stringify(box));
  const imgStyle = await page!.locator('.editor-host .bn-block-outer[data-id="e2e-cropimg"] img.bn-visual-media').evaluate((el) => ({ fit: getComputedStyle(el).objectFit, position: getComputedStyle(el).objectPosition }));
  assert.equal(imgStyle.fit, 'cover');
  await page!.locator('.cw-block-ctx-crop button:has-text("顶部")').click();
  await page!.waitForTimeout(150);
  const pos = await page!.locator('.editor-host .bn-block-outer[data-id="e2e-cropimg"] img.bn-visual-media').evaluate((el) => getComputedStyle(el).objectPosition);
  assert.match(pos, /50% 0%|center top/);
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const props = saved.blocks.find((b: any) => b.id === 'e2e-cropimg')?.props;
  assert.equal(props.cwRatio, '1:1');
  assert.equal(props.cwCrop, 'top');
  await page!.keyboard.press('Escape');
  await page!.reload();
  await page!.waitForSelector('.editor-host .bn-block-outer[data-id="e2e-cropimg"] .bn-visual-media', { timeout: 10000 });
  await page!.waitForTimeout(300);
  const reloadedOuter = page!.locator('.editor-host .bn-block-outer[data-id="e2e-cropimg"]');
  assert.equal(await reloadedOuter.getAttribute('data-cw-image-ratio'), '1:1');
  assert.equal(await reloadedOuter.getAttribute('data-cw-image-crop'), 'top');
  const box2 = await page!.locator('.editor-host .bn-block-outer[data-id="e2e-cropimg"] .bn-file-block-content-wrapper').evaluate((el) => { const r = el.getBoundingClientRect(); return { width: r.width, height: r.height }; });
  assert.ok(Math.abs(box2.width / box2.height - 1) < 0.05, 'ratio persists after reload: ' + JSON.stringify(box2));
});

test('hovering a block reveals a block actions menu button', async () => {
  const doc = await createDoc('E2E 块悬停菜单', [
    { id: 'e2e-hoverblk', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'hover me', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  const paragraph = page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').first();
  await paragraph.hover();
  await page!.waitForSelector('.cw-block-hover-btn', { timeout: 3000 });
  assert.equal(await page!.locator('.cw-block-hover-btn').getAttribute('aria-label'), '块操作菜单');
  await page!.locator('.cw-block-hover-btn').click();
  await page!.waitForSelector('.cw-block-ctx', { timeout: 3000 });
  const menu = await page!.locator('.cw-block-ctx').innerText();
  for (const item of ['复制文本', '创建副本', '转换为…', '删除']) assert.ok(menu.includes(item), 'hover menu missing ' + item);
  await page!.keyboard.press('Escape');
  await page!.waitForSelector('.cw-block-ctx', { state: 'hidden', timeout: 2000 });
});

test('share dialog copies the document link and offers exports', async () => {
  const doc = await createDoc('E2E 共享面板', [
    { id: 'e2e-share1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'share me', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.share-pill', { timeout: 10000 });
  await context!.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base }).catch(() => {});
  await page!.locator('.share-pill').click();
  await page!.waitForSelector('.cw-share-panel', { timeout: 3000 });
  const link = await page!.locator('.cw-share-field input').inputValue();
  assert.ok(link.endsWith('/doc/' + doc.id), 'share link points at document: ' + link);
  const dialogText = await page!.locator('.cw-share-panel').innerText();
  for (const item of ['导出 HTML', '导出 Markdown', '打印 / PDF']) assert.ok(dialogText.includes(item), 'share dialog missing ' + item);
  await page!.locator('.cw-share-copy').click();
  await page!.waitForFunction(() => (document.querySelector('.cw-share-copy')?.textContent || '').includes('已复制'), null, { timeout: 3000 });
  assert.equal(await page!.evaluate(() => navigator.clipboard.readText()), link);
  await page!.locator('.cw-share-close').click();
  await page!.waitForSelector('.cw-share-panel', { state: 'hidden', timeout: 2000 });
});

test('custom style panel edits page colors and persists', async () => {
  const doc = await createDoc('E2E 定制风格', [
    { id: 'e2e-style1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'custom style', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.locator('button[title="样式"]').click();
  await page!.waitForSelector('.style-tab', { timeout: 3000 });
  await page!.locator('.style-pill:has-text("定制风格")').click();
  await page!.waitForSelector('.style-custom-panel', { timeout: 3000 });
  const bg = page!.locator('input[aria-label="自定义页面背景"]');
  await bg.evaluate((el) => {
    const input = el as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, '#123456');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page!.waitForTimeout(700);
  assert.equal(await bg.inputValue(), '#123456');
  const pageBg = await page!.locator('.editor-scroll').evaluate((el) => getComputedStyle(el).backgroundColor);
  assert.equal(pageBg, 'rgb(18, 52, 86)');
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.pageStyle['page-bg'], '#123456');
  await page!.locator('.inspector-close').click();
});

test('selection comments and reactions persist on the document', async () => {
  const doc = await createDoc('E2E 评论回应', [
    { id: 'e2e-annot1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '选中文字添加批注', styles: {} }], children: [] },
  ]);
  const selectText = async () => {
    await page!.locator('.editor-host .bn-inline-content').first().click();
    await page!.keyboard.press('ControlOrMeta+A');
    await page!.waitForSelector('.sel-capsule', { timeout: 3000 });
  };
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await selectText();
  await page!.locator('.sel-capsule button[title="添加评论"]').click();
  await page!.waitForSelector('.comment-composer', { timeout: 3000 });
  await page!.locator('.comment-composer textarea').fill('这是评论内容');
  await page!.locator('.comment-send').click();
  await page!.waitForSelector('.comments-tab', { timeout: 3000 });
  const panelText = await page!.locator('.comments-tab').innerText();
  assert.match(panelText, /这是评论内容/);
  assert.match(panelText, /选中文字添加批注/);
  await page!.waitForTimeout(500);
  let saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.annotations.length, 1);
  assert.equal(saved.annotations[0].kind, 'comment');
  assert.equal(saved.annotations[0].text, '这是评论内容');
  assert.ok(saved.annotations[0].quote.includes('选中文字添加批注'));
  await page!.reload();
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForSelector('.comment-count-badge', { timeout: 5000 });
  assert.equal(await page!.locator('.comment-count-badge').innerText(), '1');
  await selectText();
  await page!.locator('.sel-capsule button[title="添加回应"]').click();
  await page!.waitForSelector('.reaction-picker', { timeout: 3000 });
  await page!.locator('.reaction-options button[title="回应 👍"]').click();
  await page!.waitForTimeout(600);
  saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.annotations.length, 2);
  assert.ok(saved.annotations.some((a: any) => a.kind === 'reaction' && a.emoji === '👍'));
  await page!.locator('.comment-top-btn').click();
  await page!.waitForSelector('.comments-tab', { timeout: 3000 });
  const afterReaction = await page!.locator('.comments-tab').innerText();
  assert.match(afterReaction, /👍/);
  assert.equal(await page!.locator('.annotation-row').count(), 2);
  await page!.locator('.annotation-delete').first().click();
  await page!.waitForTimeout(500);
  saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.annotations.length, 1);
  assert.equal(saved.annotations[0].kind, 'comment');
});

test('table cells support background colors and header toggles', async () => {
  const doc = await createDoc('E2E 表格样式', [
    { id: 'e2e-tstyle1', type: 'table', content: { type: 'tableContent', rows: [{ cells: ['A', 'B'] }, { cells: ['C', 'D'] }] }, children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host table', { timeout: 10000 });
  await page!.locator('.editor-host table').scrollIntoViewIfNeeded();
  await page!.waitForTimeout(300);
  const firstCell = page!.locator('.editor-host table td, .editor-host table th').first();
  await firstCell.click({ button: 'right' });
  await page!.waitForSelector('.cw-table-ctx', { timeout: 3000 });
  await page!.locator('.cw-table-ctx button:has-text("单元格样式…")').click();
  await page!.waitForSelector('.cw-table-ctx-style', { timeout: 2000 });
  await page!.locator('.cw-table-ctx-style button[aria-label="背景色：黄色"]').click();
  await page!.waitForTimeout(200);
  assert.equal(await page!.locator('.editor-host table td, .editor-host table th').first().getAttribute('data-background-color'), 'yellow');
  await page!.locator('.cw-table-ctx-style .cw-crop-option:has-text("整行")').click();
  await page!.locator('.cw-table-ctx-style button[aria-label="背景色：蓝色"]').click();
  await page!.waitForTimeout(250);
  const rowColors = await page!.locator('.editor-host table tr').first().locator('td,th').evaluateAll((els) => els.map((el) => el.getAttribute('data-background-color')));
  assert.deepEqual(rowColors, ['blue', 'blue']);
  await page!.locator('.cw-table-ctx-style .cw-crop-option:has-text("单元格")').click();
  await page!.locator('.cw-table-ctx-style button:has-text("设为行表头")').click();
  await page!.waitForTimeout(300);
  assert.ok(await page!.locator('.editor-host table th').count() >= 2, 'header row should render th cells');
  assert.ok((await page!.locator('.cw-table-ctx-style').innerText()).includes('取消行表头'));
  await page!.waitForTimeout(1400);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const tableBlock = saved.blocks.find((b: any) => b.id === 'e2e-tstyle1');
  const tableJson = JSON.stringify(tableBlock?.content || {});
  assert.match(tableJson, /"backgroundColor":"blue"/);
  assert.match(tableJson, /"headerRows":1/);
  await page!.keyboard.press('Escape');
  await page!.reload();
  await page!.waitForSelector('.editor-host table', { timeout: 10000 });
  await page!.waitForTimeout(300);
  assert.equal(await page!.locator('.editor-host table td, .editor-host table th').first().getAttribute('data-background-color'), 'blue');
  assert.ok(await page!.locator('.editor-host table th').count() >= 2, 'header row persists after reload');
});

test('blocks can be grouped, collapsed and ungrouped', async () => {
  const para = (id: string, text: string) => ({ id, type: 'paragraph', props: {}, content: [{ type: 'text', text, styles: {} }], children: [] });
  const doc = await createDoc('E2E 块组合', [para('e2e-grp1', 'first block'), para('e2e-grp2', 'second block'), para('e2e-grp3', 'third block')]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  const first = page!.locator('.editor-host .bn-inline-content').first();
  await first.click({ button: 'right' });
  await page!.waitForSelector('.cw-block-ctx', { timeout: 3000 });
  assert.ok((await page!.locator('.cw-block-ctx').innerText()).includes('与下方块组合'));
  await page!.locator('.cw-block-ctx button:has-text("与下方块组合")').click();
  await page!.waitForSelector('.cw-group-head', { timeout: 3000 });
  await page!.waitForTimeout(1200);
  let saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.blocks.length, 2);
  assert.equal(saved.blocks[0].type, 'group');
  assert.equal(saved.blocks[0].children.length, 2);
  assert.equal(saved.blocks[0].children[0].type, 'paragraph');
  assert.equal(saved.blocks[0].children[1].type, 'paragraph');
  const texts = await page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').allTextContents();
  assert.deepEqual(texts.map((t) => t.trim()), ['first block', 'second block', 'third block']);
  assert.match(await page!.locator('.cw-group-count').innerText(), /2 个块/);
  await page!.locator('.cw-group-toggle').click();
  await page!.waitForTimeout(300);
  const collapsedState = await page!.evaluate(() => {
    const head = document.querySelector('.editor-host .cw-group-head');
    const outer = head?.closest('.bn-block-outer');
    const group = outer?.querySelector(':scope > .bn-block > .bn-block-group');
    return { attr: outer?.getAttribute('data-cw-group-collapsed'), display: group ? getComputedStyle(group).display : 'missing' };
  });
  assert.equal(collapsedState.attr, '1');
  assert.equal(collapsedState.display, 'none', 'collapsed group hides its children: ' + JSON.stringify(collapsedState));
  await page!.waitForTimeout(1200);
  saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.blocks[0].props.collapsed, true);
  await page!.locator('.cw-group-head').click({ button: 'right' });
  await page!.waitForSelector('.cw-block-ctx', { timeout: 3000 });
  assert.ok((await page!.locator('.cw-block-ctx').innerText()).includes('取消组合'));
  await page!.locator('.cw-block-ctx button:has-text("取消组合")').click();
  await page!.waitForSelector('.cw-group-head', { state: 'hidden', timeout: 3000 });
  await page!.waitForTimeout(1200);
  saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  assert.equal(saved.blocks.length, 3);
  assert.ok(saved.blocks.every((b: any) => b.type === 'paragraph'));
  const after = await page!.locator('.editor-host .bn-block-content[data-content-type="paragraph"] .bn-inline-content').allTextContents();
  assert.deepEqual(after.map((t) => t.trim()), ['first block', 'second block', 'third block']);
});

test('selection toolbar applies underline and clears inline formatting', async () => {
  const doc = await createDoc('E2E 行内格式', [
    { id: 'e2e-inline1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'inline format sample', styles: {} }], children: [] },
  ]);
  const selectText = async () => {
    await page!.locator('.editor-host .bn-inline-content').first().click();
    await page!.keyboard.press('ControlOrMeta+A');
    await page!.waitForSelector('.sel-capsule', { timeout: 3000 });
  };
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await selectText();
  await page!.locator('.sel-capsule button[title="更多"]').click();
  await page!.waitForSelector('.sel-more-menu', { timeout: 3000 });
  const moreText = await page!.locator('.sel-more-menu').innerText();
  assert.match(moreText, /下划线/);
  assert.match(moreText, /清除格式/);
  await page!.locator('.sel-more-menu button:has-text("下划线")').click();
  await page!.waitForTimeout(900);
  let saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  let paragraph = saved.blocks.find((b: any) => b.id === 'e2e-inline1');
  assert.match(JSON.stringify(paragraph.content), /"underline":true/);
  await selectText();
  await page!.locator('.sel-capsule button[title="更多"]').click();
  await page!.waitForSelector('.sel-more-menu', { timeout: 3000 });
  await page!.locator('.sel-more-menu button:has-text("清除格式")').click();
  await page!.waitForTimeout(900);
  saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  paragraph = saved.blocks.find((b: any) => b.id === 'e2e-inline1');
  assert.doesNotMatch(JSON.stringify(paragraph.content), /"underline":true/);
});

test('table cell colors use dark variants on dark pages', async () => {
  const doc = await createDoc('E2E 表格暗色', [
    { id: 'e2e-tdark1', type: 'table', content: { type: 'tableContent', rows: [{ cells: ['A', 'B'] }, { cells: ['C', 'D'] }] }, children: [] },
  ], { pageStyle: { 'page-bg': '#161616', 'doc-color': '#1f1f1f', 'text-color': '#e8e8e8' } });
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.doc-page.theme-page .editor-host table', { timeout: 10000 });
  await page!.locator('.editor-host table').scrollIntoViewIfNeeded();
  await page!.waitForTimeout(300);
  await page!.locator('.editor-host table td').first().click({ button: 'right' });
  await page!.waitForSelector('.cw-table-ctx', { timeout: 3000 });
  await page!.locator('.cw-table-ctx button:has-text("单元格样式…")').click();
  await page!.waitForSelector('.cw-table-ctx-style', { timeout: 2000 });
  const blueSwatch = page!.locator('.cw-table-ctx-style button[aria-label="背景色：蓝色"] .cw-table-color-dot');
  assert.equal(await blueSwatch.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(42, 64, 88)');
  await page!.locator('.cw-table-ctx-style button[aria-label="背景色：蓝色"]').click();
  await page!.waitForTimeout(300);
  const colors = await page!.locator('.editor-host table td').first().evaluate((el) => { const cs = getComputedStyle(el); return { bg: cs.backgroundColor, fg: cs.color }; });
  assert.equal(colors.bg, 'rgb(42, 64, 88)');
  assert.equal(colors.fg, 'rgb(240, 240, 242)');
  await page!.waitForTimeout(900);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const tableBlock = saved.blocks.find((b: any) => b.id === 'e2e-tdark1');
  assert.match(JSON.stringify(tableBlock?.content || {}), /"backgroundColor":"blue"/);
  await page!.keyboard.press('Escape');
  await page!.reload();
  await page!.waitForSelector('.doc-page.theme-page .editor-host table', { timeout: 10000 });
  await page!.waitForTimeout(300);
  const reloaded = await page!.locator('.editor-host table td').first().evaluate((el) => getComputedStyle(el).backgroundColor);
  assert.equal(reloaded, 'rgb(42, 64, 88)');
});

test('table borders, stripes and radius can be styled and persist', async () => {
  const doc = await createDoc('E2E 表格样式', [
    { id: 'e2e-tblstyle1', type: 'table', content: { type: 'tableContent', rows: [{ cells: ['A', 'B'] }, { cells: ['C', 'D'] }, { cells: ['E', 'F'] }] }, children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host table', { timeout: 10000 });
  await page!.locator('.editor-host table').scrollIntoViewIfNeeded();
  await page!.waitForTimeout(300);
  await page!.locator('.editor-host table td').first().click({ button: 'right' });
  await page!.waitForSelector('.cw-table-ctx', { timeout: 3000 });
  await page!.locator('.cw-table-ctx button:has-text("表格样式…")').click();
  await page!.waitForSelector('.cw-table-ctx button:has-text("仅横线")', { timeout: 2000 });
  await page!.locator('.cw-table-ctx button:has-text("仅横线")').click();
  await page!.locator('.cw-table-ctx button:has-text("条纹行：关")').click();
  await page!.locator('.cw-table-ctx button:has-text("直角")').click();
  await page!.waitForTimeout(300);
  const look = await page!.evaluate(() => {
    const outer = document.querySelector('.editor-host .bn-block-outer[data-cw-table-border]') as HTMLElement | null;
    const table = document.querySelector('.editor-host table') as HTMLTableElement | null;
    const secondRowCell = table?.rows[1]?.cells[0];
    const firstRowCell = table?.rows[0]?.cells[0];
    const cs = (el: Element | null | undefined) => el ? getComputedStyle(el) : null;
    return {
      border: outer?.dataset.cwTableBorder, stripe: outer?.dataset.cwTableStripe, radius: outer?.dataset.cwTableRadius,
      secondLeft: cs(secondRowCell)?.borderLeftColor, secondBg: cs(secondRowCell)?.backgroundColor,
      firstLeft: cs(firstRowCell)?.borderLeftColor, tableRadius: cs(table)?.borderRadius,
    };
  });
  assert.equal(look.border, 'rows');
  assert.equal(look.stripe, 'on');
  assert.equal(look.radius, 'rounded');
  assert.equal(look.secondLeft, 'rgba(0, 0, 0, 0)');
  assert.notEqual(look.secondBg, 'rgba(0, 0, 0, 0)');
  assert.equal(look.tableRadius, '8px');
  await page!.waitForTimeout(1200);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const style = saved.tableStyles?.['e2e-tblstyle1'];
  assert.equal(style?.border, 'rows');
  assert.equal(style?.stripe, 'on');
  assert.equal(style?.radius, 'rounded');
  await page!.keyboard.press('Escape');
  await page!.reload();
  await page!.waitForSelector('.editor-host table', { timeout: 10000 });
  await page!.waitForTimeout(400);
  const reloaded = await page!.evaluate(() => {
    const outer = document.querySelector('.editor-host .bn-block-outer[data-cw-table-border]') as HTMLElement | null;
    const table = document.querySelector('.editor-host table') as HTMLTableElement | null;
    const cell = table?.rows[1]?.cells[0];
    return { border: outer?.dataset.cwTableBorder, stripe: outer?.dataset.cwTableStripe, radius: outer?.dataset.cwTableRadius, secondBg: cell ? getComputedStyle(cell).backgroundColor : '' };
  });
  assert.equal(reloaded.border, 'rows');
  assert.equal(reloaded.stripe, 'on');
  assert.equal(reloaded.radius, 'rounded');
  assert.notEqual(reloaded.secondBg, 'rgba(0, 0, 0, 0)');
});

test('dark pages keep gray toggle groups readable', async () => {
  const prevTheme = await page!.evaluate(() => localStorage.getItem('cw-theme'));
  const doc = await createDoc('E2E 深色折叠分组', [
    { id: 'e2e-tgg1', type: 'toggleListItem', props: { backgroundColor: 'gray' }, content: [{ type: 'text', text: '分组标题', styles: {} }], children: [
      { id: 'e2e-tgg2', type: 'paragraph', props: {}, content: [{ type: 'text', text: '分组正文', styles: {} }], children: [] },
    ] },
  ]);
  try {
    await page!.evaluate(() => localStorage.setItem('cw-theme', 'dark'));
    await page!.goto(base + '/doc/' + doc.id);
    await page!.waitForSelector('.editor-host .bn-toggle-frame', { timeout: 10000 });
    await page!.waitForTimeout(400);
    const look = await page!.evaluate(() => {
      const texts = [...document.querySelectorAll('.editor-host .bn-inline-content')];
      const title = texts.find((el) => (el.textContent || '').includes('分组标题'));
      const body = texts.find((el) => (el.textContent || '').includes('分组正文'));
      const outer = title?.closest('.bn-block-outer');
      const lum = (color: string) => { const m = (color.match(/[\d.]+/g) || []).map(Number); return m.length >= 3 ? m[0] * 0.2126 + m[1] * 0.7152 + m[2] * 0.0722 : null; };
      const bg = outer ? getComputedStyle(outer).backgroundColor : '';
      const tc = title ? getComputedStyle(title).color : '';
      const bc = body ? getComputedStyle(body).color : '';
      return { bg, bgLum: lum(bg), titleLum: lum(tc), bodyLum: lum(bc) };
    });
    assert.ok(look.bgLum !== null && look.bgLum < 80, 'toggle group background should be dark: ' + look.bg);
    assert.ok(look.titleLum !== null && look.titleLum > 150, 'toggle title should be light on dark group');
    assert.ok(look.bodyLum !== null && look.bodyLum > 150, 'toggle body should be light on dark group');
  } finally {
    await page!.evaluate((v) => { if (v === null) localStorage.removeItem('cw-theme'); else localStorage.setItem('cw-theme', v); }, prevTheme);
  }
});

test('insert panel keeps all entries, filters by search and inserts distinct divider styles', async () => {
  const doc = await createDoc('E2E 插入面板', [
    { id: 'e2e-ins1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '插入起点', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  await page!.locator('.editor-host .bn-editor').click();
  await page!.click('button[title="插入"]');
  await page!.waitForSelector('.insert-tile', { timeout: 3000 });
  assert.ok(await page!.locator('.insert-hint').count() > 0, 'insert hint visible');
  assert.match(await page!.locator('.insert-hint').innerText(), /插入/);
  for (const shown of ['卡片', '白板', '图库', 'Kanban', 'Unsplash']) {
    assert.ok(await page!.locator('.insert-tile[title="' + shown + '"]').count() > 0, shown + ' entry stays in insert panel');
  }
  assert.ok(await page!.locator('.insert-section-label:has-text("合集")').count() > 0, 'collection group stays in insert panel');
  const search = page!.locator('input[aria-label="搜索插入内容"]');
  await search.fill('分页');
  const titles = await page!.locator('.insert-tile').evaluateAll((els) => els.map((el) => el.getAttribute('title')));
  assert.ok(titles.length > 0 && titles.every((t) => (t || '').includes('分页')), 'filtered titles: ' + titles.join(','));
  await search.fill('不存在的项目');
  await page!.waitForSelector('.insert-empty', { timeout: 2000 });
  await search.fill('');
  for (const label of ['超薄', '薄型', '常规', '小标题']) {
    await page!.locator('.insert-tile[title="' + label + '"]').first().click();
    await page!.waitForTimeout(150);
  }
  await page!.waitForFunction(() => document.querySelectorAll('.editor-host .bn-block-outer[data-cw-line]').length === 4, undefined, { timeout: 3000 });
  const styles = await page!.evaluate(() => [...document.querySelectorAll('.editor-host .bn-block-outer[data-cw-line]')].map((el) => {
    const hr = el.querySelector('.bn-block-content[data-content-type="divider"] hr');
    const cs = hr ? getComputedStyle(hr) : null;
    return { line: (el as HTMLElement).dataset.cwLine, width: cs?.borderTopWidth || '', marginTop: cs?.marginTop || '' };
  }));
  const byLine = Object.fromEntries(styles.map((s) => [s.line, s]));
  assert.deepEqual(Object.keys(byLine).sort(), ['heading', 'l', 'regular', 'xl']);
  assert.equal(byLine.heading.width, '2px');
  assert.equal(byLine.xl.marginTop, '10px');
  assert.equal(byLine.l.marginTop, '16px');
  await page!.waitForTimeout(1200);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const lines = saved.blocks.filter((b: any) => b.type === 'divider').map((b: any) => b.props?.cwLine);
  assert.deepEqual(lines.sort(), ['heading', 'l', 'regular', 'xl']);
  await page!.reload();
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(500);
  const reloaded = await page!.locator('.editor-host .bn-block-outer[data-cw-line]').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.cwLine));
  assert.deepEqual(reloaded.sort(), ['heading', 'l', 'regular', 'xl']);
});

test('sidebar folders expand to documents, icon picker is not clipped and no divider line', async () => {
  const prevOpen = await page!.evaluate(() => localStorage.getItem('cw-open-folders'));
  await page!.evaluate(() => localStorage.removeItem('cw-open-folders'));
  try {
    const spaces = await (await context!.request.get(base + '/api/spaces')).json();
    const folderRes = await context!.request.post(base + '/api/folders', { data: { name: 'E2E 展开文件夹', icon: '📚', spaceId: spaces[0].id } });
    assert.equal(folderRes.status(), 201);
    const folder = await folderRes.json();
    await createDoc('E2E 文件夹文档', [
      { id: 'e2e-fd1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '文件夹内容', styles: {} }], children: [] },
    ], { folderId: folder.id });
    await page!.goto(base + '/');
    await page!.waitForSelector('.sidebar', { timeout: 10000 });
    await page!.waitForTimeout(400);
    const row = page!.locator('.sb-folder-row', { hasText: 'E2E 展开文件夹' }).first();
    assert.equal(await row.locator('.sb-caret').isDisabled(), false, 'folder with documents is expandable');
    assert.equal(await page!.locator('.sb-folder-doc', { hasText: 'E2E 文件夹文档' }).count(), 0);
    await row.locator('.sb-caret').click();
    await page!.waitForSelector('.sb-folder-doc:has-text("E2E 文件夹文档")', { timeout: 3000 });
    assert.equal(await row.locator('.sb-caret').getAttribute('aria-expanded'), 'true');
    await page!.locator('.sb-folder-doc', { hasText: 'E2E 文件夹文档' }).first().click();
    await page!.waitForFunction(() => (document.querySelector('.doc-title-input') as HTMLInputElement | null)?.value === 'E2E 文件夹文档', undefined, { timeout: 10000 });
    await page!.goto(base + '/');
    await page!.waitForSelector('.sidebar', { timeout: 10000 });
    await page!.waitForTimeout(300);
    assert.equal(await page!.locator('.sb-folder-doc', { hasText: 'E2E 文件夹文档' }).count(), 1, 'folder expanded state persists');
    const folderRow = page!.locator('.sb-folder-row', { hasText: 'E2E 展开文件夹' }).first();
    await folderRow.hover();
    await folderRow.locator('button[title="更改图标"]').click();
    await page!.waitForSelector('.folder-icon-pop', { timeout: 2000 });
    const clip = await page!.evaluate(() => {
      const pop = document.querySelector('.folder-icon-pop') as HTMLElement | null;
      const sidebar = document.querySelector('.sidebar') as HTMLElement | null;
      const pr = pop?.getBoundingClientRect(); const sr = sidebar?.getBoundingClientRect();
      return { popRight: pr?.right || 0, sideRight: sr?.right || 0, popWidth: pr?.width || 0, sideWidth: sr?.width || 0, border: sidebar ? getComputedStyle(sidebar).borderRightWidth : '' };
    });
    assert.ok(clip.popRight <= clip.sideRight + 1, 'icon popup within sidebar: ' + JSON.stringify(clip));
    assert.ok(clip.popWidth > 100, 'icon popup has usable width');
    assert.equal(clip.border, '0px', 'sidebar has no border divider');
    const rootRow = page!.locator('.sb-folder-row', { hasText: '未分类' }).first();
    const rootCaret = rootRow.locator('.sb-caret');
    assert.equal(await rootCaret.isDisabled(), false, 'uncategorized folder has documents to expand');
    await rootCaret.click();
    await page!.waitForSelector('.sb-folder-doc', { timeout: 3000 });
    assert.ok(await page!.locator('.sb-folder-doc').count() > 0, 'uncategorized documents shown');
  } finally {
    await page!.evaluate((v) => { if (v === null) localStorage.removeItem('cw-open-folders'); else localStorage.setItem('cw-open-folders', v); }, prevOpen);
  }
});

test('inline math is inserted from the insert panel and can be edited', async () => {
  const doc = await createDoc('E2E 行内公式', [
    { id: 'e2e-im1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '公式：', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(300);
  await page!.locator('.editor-host .bn-inline-content').first().click();
  await page!.keyboard.press('End');
  await page!.click('button[title="插入"]');
  await page!.waitForSelector('.insert-tile', { timeout: 3000 });
  await page!.locator('input[aria-label="搜索插入内容"]').fill('行内公式');
  await page!.locator('.insert-tile[title="行内公式"]').click();
  await page!.waitForSelector('.cw-reminder-panel input[aria-label="行内公式 LaTeX"]', { timeout: 3000 });
  await page!.locator('.cw-reminder-panel input[aria-label="行内公式 LaTeX"]').fill('a^2+b^2=c^2');
  await page!.locator('.cw-reminder-save').click();
  await page!.waitForSelector('.cw-inline-math .katex', { timeout: 5000 });
  assert.equal(await page!.locator('.editor-host .cw-inline-math').count(), 1);
  await page!.locator('.editor-host .cw-inline-math').click();
  await page!.waitForSelector('.cw-inline-math-input', { timeout: 3000 });
  await page!.locator('.cw-inline-math-input').fill('x^2');
  await page!.locator('.cw-inline-math-input').press('Enter');
  await page!.waitForTimeout(1300);
  const saved = await (await context!.request.get(base + '/api/documents/' + doc.id)).json();
  const para = saved.blocks.find((b: any) => b.id === 'e2e-im1');
  const json = JSON.stringify(para?.content || []);
  assert.match(json, /"type":"mathInline"/);
  assert.match(json, /"latex":"x\^2"/);
  await page!.reload();
  await page!.waitForSelector('.editor-host .cw-inline-math .katex', { timeout: 10000 });
  assert.equal(await page!.locator('.editor-host .cw-inline-math').count(), 1);
});

test('code block overlays follow scroll without lag and page zoom is disabled', async () => {
  const blocks: any[] = [];
  for (let i = 0; i < 24; i++) blocks.push({ id: 'e2e-scroll-p' + i, type: 'paragraph', props: {}, content: [{ type: 'text', text: '滚动测试段落 ' + i + ' ' + '内容'.repeat(30), styles: {} }], children: [] });
  blocks.push({ id: 'e2e-scroll-code', type: 'codeBlock', props: { language: 'javascript' }, content: [{ type: 'text', text: '// 示例\nconst notes = "数据";\nconsole.log(notes);', styles: {} }], children: [] });
  const doc = await createDoc('E2E 滚动与缩放', blocks);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-block-content[data-content-type="codeBlock"]', { timeout: 10000 });
  await page!.waitForSelector('.cw-code-linenos', { timeout: 5000 });
  const align = () => page!.evaluate(() => {
    const c = document.querySelector('.editor-host .bn-block-content[data-content-type="codeBlock"]') as HTMLElement | null;
    const n = document.querySelector('.cw-code-linenos') as HTMLElement | null;
    const cap = document.querySelector('.cw-code-caption') as HTMLElement | null;
    if (!c || !n || !cap) return null;
    const cr = c.getBoundingClientRect(), nr = n.getBoundingClientRect(), pr = cap.getBoundingClientRect();
    return { numDelta: nr.top - cr.top, capDelta: pr.top - cr.bottom, nums: n.textContent || '', label: cap.textContent || '', numPos: getComputedStyle(n).position };
  });
  const before = await align();
  assert.ok(before, 'overlay rendered');
  assert.equal(before.numPos, 'absolute');
  assert.equal(before.nums, '1\n2\n3');
  assert.equal(before.label, 'JavaScript Code');
  await page!.evaluate(() => { const s = document.querySelector('.editor-scroll'); if (s) s.scrollTop = 260; });
  const after = await align();
  assert.ok(after);
  assert.ok(Math.abs(after.numDelta - before.numDelta) < 1.5, 'line numbers stay glued while scrolling: ' + JSON.stringify({ before, after }));
  assert.ok(Math.abs(after.capDelta - before.capDelta) < 1.5, 'language caption stays glued while scrolling');
  const zoom = await page!.evaluate(() => {
    const wheel = new WheelEvent('wheel', { ctrlKey: true, cancelable: true, bubbles: true, deltaY: -120 });
    window.dispatchEvent(wheel);
    const key = new KeyboardEvent('keydown', { key: '=', ctrlKey: true, cancelable: true, bubbles: true });
    window.dispatchEvent(key);
    const gesture = new Event('gesturestart', { cancelable: true, bubbles: true });
    document.dispatchEvent(gesture);
    return { wheel: wheel.defaultPrevented, key: key.defaultPrevented, gesture: gesture.defaultPrevented, meta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '', touch: getComputedStyle(document.documentElement).touchAction };
  });
  assert.equal(zoom.wheel, true, 'ctrl+wheel zoom prevented');
  assert.equal(zoom.key, true, 'ctrl/cmd +/- zoom shortcut prevented');
  assert.equal(zoom.gesture, true, 'macOS gesture zoom prevented');
  assert.match(zoom.meta, /user-scalable=no/);
  assert.match(zoom.touch, /pan-x|pan-y/);
});

test('popovers close with Escape or outside click and menus animate in', async () => {
  await page!.goto(base + '/');
  await page!.waitForSelector('.sidebar', { timeout: 10000 });
  await page!.waitForTimeout(300);
  await page!.click('.space-switch');
  await page!.waitForSelector('.space-menu', { timeout: 3000 });
  const anim = await page!.evaluate(() => getComputedStyle(document.querySelector('.space-menu') as Element).animationName);
  assert.equal(anim, 'cw-pop-in');
  await page!.keyboard.press('Escape');
  await page!.waitForSelector('.space-menu', { state: 'hidden', timeout: 2000 });
  await page!.click('.space-switch');
  await page!.waitForSelector('.space-menu', { timeout: 3000 });
  await page!.click('.gallery-head');
  await page!.waitForSelector('.space-menu', { state: 'hidden', timeout: 2000 });
  const doc = await createDoc('E2E 弹层关闭', [], { icon: '😀' });
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.doc-icon-btn.big', { timeout: 10000 });
  await page!.waitForTimeout(300);
  await page!.click('.doc-icon-btn.big');
  await page!.waitForSelector('.emoji-pop', { timeout: 3000 });
  await page!.keyboard.press('Escape');
  await page!.waitForSelector('.emoji-pop', { state: 'hidden', timeout: 2000 });
  await page!.click('.doc-icon-btn.big');
  await page!.waitForSelector('.emoji-pop', { timeout: 3000 });
  await page!.click('.editor-body');
  await page!.waitForSelector('.emoji-pop', { state: 'hidden', timeout: 2000 });
});

test('document topbar owns its row above the scroll area (Craft structure)', async () => {
  const blocks: any[] = [];
  for (let i = 0; i < 30; i++) blocks.push({ id: 'e2e-top-p' + i, type: 'paragraph', props: {}, content: [{ type: 'text', text: '顶栏滚动测试 ' + i + ' ' + '内容'.repeat(35), styles: {} }], children: [] });
  const doc = await createDoc('E2E 顶栏结构', blocks);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(400);
  const measure = () => page!.evaluate(() => {
    const bar = document.querySelector('.doc-topbar') as HTMLElement | null;
    const scroll = document.querySelector('.editor-scroll') as HTMLElement | null;
    if (!bar || !scroll) return null;
    const br = bar.getBoundingClientRect(), sr = scroll.getBoundingClientRect();
    const cs = getComputedStyle(bar);
    const card = document.querySelector('.main') as HTMLElement | null;
    const cr = card ? card.getBoundingClientRect() : null;
    return { barTop: br.top, barBottom: br.bottom, barLeft: br.left, barWidth: br.width, barPos: cs.position, blur: cs.backdropFilter || (cs as any).webkitBackdropFilter || '', scrollTopRect: sr.top, scrollTop: scroll.scrollTop, scrollPad: getComputedStyle(scroll).scrollPaddingTop, insideMain: bar.closest('.main') !== null, cardTop: cr ? cr.top : -1, vw: window.innerWidth };
  });
  const before = await measure();
  assert.ok(before, 'topbar and scroll area found');
  assert.equal(before.barPos, 'relative', 'topbar is in normal layout flow');
  assert.ok(before.scrollTopRect >= before.barBottom - 1, 'scroll area starts below topbar: ' + JSON.stringify(before));
  assert.equal(before.insideMain, false, 'topbar is a global bar, not inside the content card');
  assert.equal(Math.round(before.barLeft), 0, 'topbar spans the full window width');
  assert.equal(Math.round(before.barWidth), before.vw, 'topbar spans the full window width');
  assert.ok(Math.abs(before.cardTop - before.barBottom) <= 1, 'content card starts right below the global topbar: ' + JSON.stringify(before));
  assert.equal(before.blur, 'none', 'no frosted overlay needed');
  assert.equal(before.scrollPad, '72px');
  await page!.evaluate(() => { const s = document.querySelector('.editor-scroll'); if (s) s.scrollTop = 260; });
  await page!.waitForTimeout(120);
  const after = await measure();
  assert.ok(after);
  assert.equal(after.barTop, before.barTop, 'topbar stays put while content scrolls');
  assert.equal(after.scrollTopRect, before.scrollTopRect, 'scroll area position never changes');
  assert.ok(after.scrollTop > 100, 'content actually scrolled');
});

test('selecting an image block does not outline the whole editor', async () => {
  const doc = await createDoc('E2E 选中高亮', [
    { id: 'e2e-sel-img', type: 'image', props: { url: '/pagecard-icons/adding-text.png', name: 'img', caption: '' }, children: [] },
    { id: 'e2e-sel-p', type: 'paragraph', props: {}, content: [{ type: 'text', text: '图片下方段落', styles: {} }], children: [] },
  ]);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host img.bn-visual-media', { timeout: 10000 });
  await page!.waitForTimeout(400);
  await page!.locator('.editor-host img.bn-visual-media').first().click();
  await page!.waitForTimeout(250);
  const outline = await page!.evaluate(() => { const ed = document.querySelector('.editor-host .bn-editor') as HTMLElement | null; if (!ed) return null; const cs = getComputedStyle(ed); return { style: cs.outlineStyle, width: cs.outlineWidth }; });
  assert.ok(outline);
  assert.equal(outline.style, 'none', 'editor container must not draw a focus outline');
});

test('document outline panel lists headings, searches blocks and jumps to targets', async () => {
  const blocks: any[] = [
    { id: 'e2e-toc-h1', type: 'heading', props: { level: 1 }, content: [{ type: 'text', text: '开头标题', styles: {} }], children: [] },
    { id: 'e2e-toc-p1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '这里包含独特关键词用于搜索', styles: {} }], children: [] },
    { id: 'e2e-toc-img', type: 'image', props: { url: '/pagecard-icons/adding-text.png', name: '测试图片', caption: '' }, children: [] },
    { id: 'e2e-toc-h2', type: 'heading', props: { level: 2 }, content: [{ type: 'text', text: '第二节', styles: {} }], children: [] },
  ];
  for (let i = 0; i < 22; i++) blocks.push({ id: 'e2e-toc-fill' + i, type: 'paragraph', props: {}, content: [{ type: 'text', text: '填充段落 ' + i + ' ' + '内容'.repeat(30), styles: {} }], children: [] });
  blocks.push({ id: 'e2e-toc-h3', type: 'heading', props: { level: 2 }, content: [{ type: 'text', text: '底部标题', styles: {} }], children: [] });
  const doc = await createDoc('E2E 目录面板', blocks);
  await page!.goto(base + '/doc/' + doc.id);
  await page!.waitForSelector('.editor-host .bn-editor', { timeout: 10000 });
  await page!.waitForTimeout(500);
  await page!.hover('.sidebar-mode-pill');
  await page!.waitForTimeout(300);
  if ((await page!.locator('.sidebar-mode-pill button[title="文档目录"]').getAttribute('aria-selected')) !== 'true') {
    await page!.click('.sidebar-mode-pill button[title="文档目录"]');
  }
  await page!.waitForSelector('.doc-toc-panel', { timeout: 3000 });
  const widthToc = await page!.evaluate(() => document.querySelector('.editor-scroll')?.getBoundingClientRect().width || 0);
  assert.equal(await page!.locator('.sidebar-mode-pill').isVisible(), true, 'floating sidebar switch is visible in document view');
  assert.equal(await page!.locator('.sidebar-mode-pill button[title="文档目录"]').getAttribute('aria-selected'), 'true');
  const pillGeo = await page!.evaluate(() => {
    const pill = document.querySelector('.sidebar-mode-pill') as HTMLElement | null;
    const side = document.querySelector('aside.sidebar.doc-toc-panel') as HTMLElement | null;
    if (!pill || !side) return null;
    const p = pill.getBoundingClientRect(); const s = side.getBoundingClientRect();
    const dots = pill.querySelector('.sidebar-mode-dots') as HTMLElement | null;
    const tab = pill.querySelector('.sidebar-mode-tab') as HTMLElement | null;
    return { pillLeft: p.left, pillWidth: p.width, pillHeight: p.height, sideCenterX: s.x + s.width / 2, pillBottomGap: s.bottom - p.bottom, inside: p.left >= s.left && p.right <= s.right && p.top >= s.top && p.bottom <= s.bottom, dotsVisible: dots ? getComputedStyle(dots).display !== 'none' : false, tabOpacity: tab ? getComputedStyle(tab).opacity : '1' };
  });
  assert.ok(pillGeo, 'pill and sidebar should exist');
  const idleCenter = pillGeo!.pillLeft + pillGeo!.pillWidth / 2;
  assert.ok(Math.abs(idleCenter - pillGeo!.sideCenterX) <= 1, 'collapsed pill is horizontally centered in the sidebar: ' + JSON.stringify(pillGeo));
  assert.equal(Math.round(pillGeo!.pillWidth), 50, 'pill is collapsed to the small two-dot form by default');
  assert.equal(Math.round(pillGeo!.pillHeight), 24);
  assert.equal(pillGeo!.dotsVisible, true, 'collapsed pill shows the two dots');
  assert.equal(pillGeo!.tabOpacity, '0', 'full tab icons stay hidden until hover');
  assert.ok(pillGeo!.pillBottomGap >= 8 && pillGeo!.pillBottomGap <= 24, 'pill sits near the bottom of the sidebar');
  assert.equal(pillGeo!.inside, true, 'pill must not float over the content area');
  await page!.hover('.sidebar-mode-pill');
  await page!.waitForTimeout(350);
  const hoverGeo = await page!.evaluate(() => {
    const pill = document.querySelector('.sidebar-mode-pill') as HTMLElement | null;
    const side = document.querySelector('aside.sidebar.doc-toc-panel') as HTMLElement | null;
    if (!pill || !side) return null;
    const p = pill.getBoundingClientRect(); const s = side.getBoundingClientRect();
    const dots = pill.querySelector('.sidebar-mode-dots') as HTMLElement | null;
    const tab = pill.querySelector('.sidebar-mode-tab') as HTMLElement | null;
    return { pillLeft: p.left, pillWidth: p.width, pillHeight: p.height, sideCenterX: s.x + s.width / 2, inside: p.left >= s.left && p.right <= s.right && p.top >= s.top && p.bottom <= s.bottom, dotsVisible: dots ? getComputedStyle(dots).display !== 'none' : false, tabOpacity: tab ? getComputedStyle(tab).opacity : '1' };
  });
  assert.ok(hoverGeo, 'hover pill exists');
  assert.equal(Math.round(hoverGeo!.pillWidth), 90, 'hover expands the pill to the full tab width');
  assert.equal(Math.round(hoverGeo!.pillHeight), 45, 'hover expands the pill to the full tab height');
  const hoverCenter = hoverGeo!.pillLeft + hoverGeo!.pillWidth / 2;
  assert.ok(Math.abs(hoverCenter - hoverGeo!.sideCenterX) <= 1, 'expanded pill stays horizontally centered: ' + JSON.stringify(hoverGeo));
  assert.ok(Math.abs(hoverCenter - idleCenter) <= 1, 'center point must not move on hover: ' + JSON.stringify({ idleCenter, hoverCenter }));
  assert.equal(hoverGeo!.dotsVisible, false, 'dots give way to the full icons on hover');
  assert.equal(hoverGeo!.tabOpacity, '1', 'tab icons appear on hover');
  assert.equal(await page!.locator('aside.sidebar.doc-toc-panel').count(), 1, 'outline lives in the left sidebar slot');
  await page!.click('.sidebar-mode-pill button[title="文件夹"]');
  await page!.waitForSelector('.doc-toc-panel', { state: 'hidden', timeout: 2000 });
  assert.equal(await page!.locator('.sidebar .sb-nav').first().isVisible(), true, 'folder sidebar shows after switching tab');
  assert.equal(await page!.locator('.sidebar-mode-pill button[title="文件夹"]').getAttribute('aria-selected'), 'true');
  const widthFolders = await page!.evaluate(() => document.querySelector('.editor-scroll')?.getBoundingClientRect().width || 0);
  assert.ok(Math.abs(widthFolders - widthToc) <= 1, 'content area width must not shrink: ' + widthToc + ' -> ' + widthFolders);
  await page!.click('.sidebar-mode-pill button[title="文档目录"]');
  await page!.waitForSelector('.doc-toc-panel', { timeout: 3000 });
  assert.equal(await page!.locator('.sidebar .sb-nav').first().isVisible(), false, 'global sidebar is replaced while outline is open');
  const widthAfter = await page!.evaluate(() => document.querySelector('.editor-scroll')?.getBoundingClientRect().width || 0);
  assert.ok(Math.abs(widthAfter - widthToc) <= 1, 'content area width must not shrink: ' + widthToc + ' -> ' + widthAfter);
  assert.equal(await page!.locator('.doc-toc-doc-title').innerText(), 'E2E 目录面板');
  assert.equal(await page!.locator('.doc-toc-tab').count(), 3);
  const items = await page!.locator('.doc-toc-item').allInnerTexts();
  assert.deepEqual(items.map((t) => t.trim()), ['E2E 目录面板', '开头标题', '第二节', '底部标题']);

  await page!.locator('.doc-toc-item', { hasText: '底部标题' }).click();
  await page!.waitForFunction(() => { const s = document.querySelector('.editor-scroll'); const el = document.querySelector('.editor-host .bn-block-outer[data-id="e2e-toc-h3"]'); if (!s || !el) return false; const sr = s.getBoundingClientRect(); const er = el.getBoundingClientRect(); return s.scrollTop > 50 && er.top >= sr.top - 80 && er.top < sr.bottom; }, undefined, { timeout: 4000 });
  await page!.locator('.doc-toc-tab[title="搜索"]').click();
  await page!.fill('input[aria-label="在文档中查找"]', '独特关键词');
  await page!.waitForFunction(() => (document.querySelector('.doc-toc-list')?.textContent || '').includes('独特关键词'), undefined, { timeout: 3000 });
  await page!.fill('input[aria-label="在文档中查找"]', '完全不存在的内容');
  await page!.waitForSelector('.doc-toc-empty', { timeout: 2000 });
  await page!.locator('.doc-toc-tab[title="附件"]').click();
  await page!.waitForFunction(() => (document.querySelector('.doc-toc-list')?.textContent || '').includes('测试图片'), undefined, { timeout: 3000 });
  await page!.hover('.sidebar-mode-pill');
  await page!.waitForTimeout(300);
  await page!.click('.sidebar-mode-pill button[title="文件夹"]');
  await page!.waitForSelector('.doc-toc-panel', { state: 'hidden', timeout: 2000 });
  assert.equal(await page!.locator('.sidebar .sb-nav').first().isVisible(), true, 'global sidebar returns after switching to folders');
});
