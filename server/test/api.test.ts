import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PASSWORD = 'test-password';
let dataDir = '';
let base = '';
let server: ChildProcess | null = null;
let cookie = '';
let serverLog = '';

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

async function api(pathname: string, opts: { method?: string; body?: any; auth?: boolean } = {}) {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (!opts.auth) headers.cookie = cookie;
  const res = await fetch(base + pathname, {
    method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = text;
  try { json = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  return { status: res.status, body: json, headers: res.headers };
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'craft-web-test-'));
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  const tsx = path.join(SERVER_ROOT, 'node_modules', '.bin', 'tsx');
  server = spawn(tsx, ['src/index.ts'], {
    cwd: SERVER_ROOT,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: dataDir, APP_PASSWORD: PASSWORD, WEB_DIST: path.join(SERVER_ROOT, '..', 'web', 'dist') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout?.on('data', (d) => { serverLog += String(d); });
  server.stderr?.on('data', (d) => { serverLog += String(d); });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(base + '/api/health');
      if (res.ok) break;
    } catch { /* not ready */ }
    if (server.exitCode !== null) throw new Error('server exited early:\n' + serverLog);
    await new Promise((r) => setTimeout(r, 150));
  }
  const health = await fetch(base + '/api/health').catch(() => null);
  if (!health?.ok) throw new Error('server did not become ready:\n' + serverLog);
  const login = await api('/api/login', { method: 'POST', body: { password: PASSWORD }, auth: true });
  assert.equal(login.status, 200);
  const raw = login.headers.get('set-cookie') || '';
  cookie = raw.split(';')[0];
  assert.ok(cookie.startsWith('cw_session='), 'expected session cookie');
});

after(async () => {
  if (server && server.exitCode === null) {
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 200));
    if (server.exitCode === null) server.kill('SIGKILL');
  }
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

test('auth endpoints require login', async () => {
  const anon = await api('/api/documents', { auth: true });
  assert.equal(anon.status, 401);
  const me = await api('/api/me');
  assert.equal(me.body.authenticated, true);
  const bad = await api('/api/login', { method: 'POST', body: { password: 'wrong' }, auth: true });
  assert.equal(bad.status, 401);
});

test('document CRUD and search', async () => {
  const spaces = await api('/api/spaces');
  const spaceId = spaces.body[0].id;
  const created = await api('/api/documents', { body: { title: 'API 测试文档', spaceId, blocks: [{ id: 'b1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '可搜索的关键词 zebra', styles: {} }], children: [] }] } });
  assert.equal(created.status, 201);
  const id = created.body.id;
  const fetched = await api('/api/documents/' + id);
  assert.equal(fetched.body.title, 'API 测试文档');
  assert.equal(fetched.body.parentId, '');
  const updated = await api('/api/documents/' + id, { method: 'PUT', body: { title: '改名后的文档', tags: ['测试'] } });
  assert.equal(updated.status, 200);
  const search = await api('/api/search?q=zebra');
  assert.equal(search.status, 200);
  assert.ok(search.body.some((d: any) => d.id === id));
  const missing = await api('/api/documents/does-not-exist');
  assert.equal(missing.status, 404);
});

test('pageLink links child, duplicate rewrites refs, delete is recursive', async () => {
  const spaces = await api('/api/spaces');
  const spaceId = spaces.body[0].id;
  const child = await api('/api/documents', { body: { title: '子页', spaceId, blocks: [{ id: 'c1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '子页正文', styles: {} }], children: [] }] } });
  const childId = child.body.id;
  const parent = await api('/api/documents', { body: { title: '父页', spaceId, blocks: [
    { id: 'p1', type: 'paragraph', props: {}, content: [
      { type: 'text', text: '见 ', styles: {} },
      { type: 'link', href: 'craftweb://doc/' + childId, content: [{ type: 'text', text: '链接', styles: {} }] },
    ], children: [] },
    { id: 'p2', type: 'pageLink', props: { docId: childId, title: '子页', icon: '📄' }, children: [] },
  ] } });
  const parentId = parent.body.id;
  const metas = (await api('/api/documents')).body;
  assert.equal(metas.find((d: any) => d.id === childId).parentId, parentId);

  const dup = await api('/api/documents/' + parentId + '/duplicate', { method: 'POST' });
  assert.equal(dup.status, 201);
  assert.equal(dup.body.title, '父页 副本');
  const dupChildren = (await api('/api/documents')).body.filter((d: any) => d.parentId === dup.body.id);
  assert.equal(dupChildren.length, 1);
  const newChildId = dupChildren[0].id;
  const link = dup.body.blocks.find((b: any) => b.type === 'pageLink');
  assert.equal(link.props.docId, newChildId);
  const inlineLink = dup.body.blocks.find((b: any) => b.id === 'p1').content.find((c: any) => c.type === 'link');
  assert.equal(inlineLink.href, 'craftweb://doc/' + newChildId);

  const del = await api('/api/documents/' + parentId, { method: 'DELETE' });
  assert.equal(del.status, 200);
  assert.equal(del.body.deleted, 2);
  const after = (await api('/api/documents')).body;
  assert.equal(after.some((d: any) => d.id === parentId || d.id === childId), false);

  const delDup = await api('/api/documents/' + dup.body.id, { method: 'DELETE' });
  assert.equal(delDup.status, 200);
  assert.equal(delDup.body.deleted, 2);
});

test('folders support icon editing and document counts data', async () => {
  const spaces = await api('/api/spaces');
  const spaceId = spaces.body[0].id;
  const folder = await api('/api/folders', { body: { name: '测试文件夹', spaceId } });
  assert.equal(folder.status, 201);
  const updated = await api('/api/folders/' + folder.body.id, { method: 'PUT', body: { icon: '📚' } });
  assert.equal(updated.status, 200);
  const folders = (await api('/api/folders')).body;
  assert.equal(folders.find((f: any) => f.id === folder.body.id).icon, '📚');
  const doc = await api('/api/documents', { body: { title: '文件夹内文档', spaceId, folderId: folder.body.id } });
  assert.equal(doc.body.folderId, folder.body.id);
});

test('trash soft-deletes, restores and permanently deletes document trees', async () => {
  const spaces = await api('/api/spaces');
  const spaceId = spaces.body[0].id;
  const child = await api('/api/documents', { body: { title: '回收站子页', spaceId } });
  const parent = await api('/api/documents', { body: { title: '回收站父页', spaceId, blocks: [{ id: 'tr1', type: 'pageLink', props: { docId: child.body.id, title: '回收站子页', icon: '📄' }, children: [] }] } });
  const del = await api('/api/documents/' + parent.body.id, { method: 'DELETE' });
  assert.equal(del.status, 200);
  assert.equal(del.body.trashed, true);
  const metas = (await api('/api/documents')).body;
  assert.equal(metas.some((d: any) => d.id === parent.body.id || d.id === child.body.id), false);
  assert.equal((await api('/api/documents/' + parent.body.id)).status, 404);
  const trash = (await api('/api/trash')).body;
  assert.ok(trash.some((d: any) => d.id === parent.body.id));
  assert.ok(trash.some((d: any) => d.id === child.body.id));

  const restored = await api('/api/trash/' + parent.body.id + '/restore', { method: 'POST' });
  assert.equal(restored.status, 200);
  assert.equal(restored.body.restored, 2);
  const afterRestore = (await api('/api/documents')).body;
  assert.ok(afterRestore.some((d: any) => d.id === parent.body.id));
  assert.equal(afterRestore.find((d: any) => d.id === child.body.id).parentId, parent.body.id);

  await api('/api/documents/' + parent.body.id, { method: 'DELETE' });
  const wipe = await api('/api/trash/' + parent.body.id, { method: 'DELETE' });
  assert.equal(wipe.status, 200);
  assert.equal(wipe.body.deleted, 2);
  const trashAfter = (await api('/api/trash')).body;
  assert.equal(trashAfter.some((d: any) => d.id === parent.body.id || d.id === child.body.id), false);
});

test('version history snapshots edits, manual snapshots and restores', async () => {
  const spaces = await api('/api/spaces');
  const spaceId = spaces.body[0].id;
  const textBlock = (id: string, text: string) => ({ id, type: 'paragraph', props: {}, content: [{ type: 'text', text, styles: {} }], children: [] });
  const doc = await api('/api/documents', { body: { title: '版本页', spaceId, blocks: [textBlock('v1', '第一版内容')] } });
  const id = doc.body.id;
  await api('/api/documents/' + id, { method: 'PUT', body: { blocks: [textBlock('v1', '第二版内容')] } });
  await api('/api/documents/' + id, { method: 'PUT', body: { blocks: [textBlock('v1', '第三版内容')] } });
  let versions = (await api('/api/documents/' + id + '/versions')).body;
  assert.equal(versions.length, 1, 'auto snapshots are throttled within 5 minutes');
  const manual = await api('/api/documents/' + id + '/versions', { method: 'POST' });
  assert.equal(manual.status, 201);
  versions = (await api('/api/documents/' + id + '/versions')).body;
  assert.equal(versions.length, 2);

  let oldVersionId = 0;
  for (const v of versions) {
    const detail = (await api('/api/documents/' + id + '/versions/' + v.id)).body;
    if (JSON.stringify(detail.blocks).includes('第一版内容')) oldVersionId = v.id;
  }
  assert.ok(oldVersionId > 0, 'expected snapshot of first version');
  const restore = await api('/api/documents/' + id + '/versions/' + oldVersionId + '/restore', { method: 'POST' });
  assert.equal(restore.status, 200);
  assert.ok(JSON.stringify(restore.body.document.blocks).includes('第一版内容'));
  const current = (await api('/api/documents/' + id)).body;
  assert.ok(JSON.stringify(current.blocks).includes('第一版内容'));
  versions = (await api('/api/documents/' + id + '/versions')).body;
  assert.ok(versions.some((v: any) => v.reason === 'before-restore'), 'restoring creates a safety snapshot');
});

test('backups can be listed, created and downloaded', async () => {
  const list = await api('/api/backups');
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.body));
  const created = await api('/api/backups', { method: 'POST' });
  assert.equal(created.status, 201);
  assert.match(created.body.name, /^craftweb-\d{8}-\d{6}(-\d+)?\.db$/);
  const list2 = await api('/api/backups');
  assert.ok(list2.body.some((b: any) => b.name === created.body.name && b.size > 0));
  const dl = await fetch(base + '/api/backups/' + created.body.name, { headers: { cookie } });
  assert.equal(dl.status, 200);
  assert.match(dl.headers.get('content-disposition') || '', /attachment/);
  const buf = Buffer.from(await dl.arrayBuffer());
  assert.equal(buf.subarray(0, 15).toString(), 'SQLite format 3');
  const bad = await api('/api/backups/not-a-backup.db');
  assert.equal(bad.status, 400);
});

test('tasks API aggregates checklist items and reflects toggles', async () => {
  const spaces = await api('/api/spaces');
  const doc = await api('/api/documents', { body: { title: '任务聚合测试', spaceId: spaces.body[0].id, blocks: [
    { id: 'task-1', type: 'checkListItem', props: { checked: false }, content: [{ type: 'text', text: '写周报', styles: {} }], children: [] },
    { id: 'p-1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '普通段落', styles: {} }], children: [] },
  ] } });
  let tasks = (await api('/api/tasks')).body;
  const found = tasks.find((t: any) => t.docId === doc.body.id && t.blockId === 'task-1');
  assert.ok(found);
  assert.equal(found.text, '写周报');
  assert.equal(found.checked, false);
  await api('/api/documents/' + doc.body.id, { method: 'PUT', body: { blocks: [
    { id: 'task-1', type: 'checkListItem', props: { checked: true }, content: [{ type: 'text', text: '写周报', styles: {} }], children: [] },
    { id: 'p-1', type: 'paragraph', props: {}, content: [{ type: 'text', text: '普通段落', styles: {} }], children: [] },
  ] } });
  tasks = (await api('/api/tasks')).body;
  assert.equal(tasks.find((t: any) => t.docId === doc.body.id && t.blockId === 'task-1').checked, true);
  await api('/api/documents/' + doc.body.id, { method: 'DELETE' });
});

test('search ranks title matches above body matches and requires every term', async () => {
  const spaces = await api('/api/spaces');
  const titleDoc = await api('/api/documents', { body: { title: 'Zebra 标题优先', spaceId: spaces.body[0].id, blocks: [] } });
  const bodyDoc = await api('/api/documents', { body: { title: '正文关键词文档', spaceId: spaces.body[0].id, blocks: [
    { id: 's-p1', type: 'paragraph', props: {}, content: [{ type: 'text', text: 'zebra 正文 alpha 关键词', styles: {} }], children: [] },
  ] } });
  const one = await api('/api/search?q=' + encodeURIComponent('zebra'));
  const ids = one.body.map((d: any) => d.id);
  assert.ok(ids.includes(titleDoc.body.id) && ids.includes(bodyDoc.body.id));
  assert.ok(ids.indexOf(titleDoc.body.id) < ids.indexOf(bodyDoc.body.id), 'title match should be ranked first');
  const multi = await api('/api/search?q=' + encodeURIComponent('zebra alpha'));
  assert.ok(multi.body.some((d: any) => d.id === bodyDoc.body.id), 'multi-term search finds documents containing all terms');
  assert.ok(!multi.body.some((d: any) => d.id === titleDoc.body.id), 'multi-term search excludes documents missing a term');
  const found = multi.body.find((d: any) => d.id === bodyDoc.body.id);
  assert.match(found.snippet, /zebra/i);
  await api('/api/documents/' + titleDoc.body.id, { method: 'DELETE' });
  await api('/api/documents/' + bodyDoc.body.id, { method: 'DELETE' });
});

test('backup restore rolls back data, keeps the session and creates a safety backup', async () => {
  const spaces = await api('/api/spaces');
  const before = await api('/api/documents', { body: { title: '恢复前文档', spaceId: spaces.body[0].id, blocks: [] } });
  const backup = await api('/api/backups', { method: 'POST' });
  const after = await api('/api/documents', { body: { title: '备份后新增文档', spaceId: spaces.body[0].id, blocks: [] } });
  const badName = await api('/api/backups/not-a-backup.db/restore', { method: 'POST' });
  assert.equal(badName.status, 400);
  const restored = await api('/api/backups/' + backup.body.name + '/restore', { method: 'POST' });
  assert.equal(restored.status, 200);
  assert.ok(restored.body.safetyBackup && restored.body.safetyBackup !== backup.body.name);
  const docs = (await api('/api/documents')).body;
  assert.ok(docs.some((d: any) => d.id === before.body.id));
  assert.ok(!docs.some((d: any) => d.id === after.body.id));
  const list = await api('/api/backups');
  assert.ok(list.body.some((b: any) => b.name === restored.body.safetyBackup));
  const undo = await api('/api/backups/' + restored.body.safetyBackup + '/restore', { method: 'POST' });
  assert.equal(undo.status, 200);
  const docs2 = (await api('/api/documents')).body;
  assert.ok(docs2.some((d: any) => d.id === after.body.id), 'safety backup can undo the restore');

  // restore by uploading a backup file
  const dl = await fetch(base + '/api/backups/' + restored.body.safetyBackup, { headers: { cookie } });
  const bytes = await dl.arrayBuffer();
  const extra = await api('/api/documents', { body: { title: '上传恢复应回滚', spaceId: spaces.body[0].id, blocks: [] } });
  const fd = new FormData();
  fd.append('file', new Blob([bytes]), 'backup.db');
  const up = await fetch(base + '/api/backups/restore-upload', { method: 'POST', headers: { cookie }, body: fd });
  assert.equal(up.status, 200);
  const upBody: any = await up.json();
  assert.ok(upBody.safetyBackup);
  const docs3 = (await api('/api/documents')).body;
  assert.ok(docs3.some((d: any) => d.id === after.body.id));
  assert.ok(!docs3.some((d: any) => d.id === extra.body.id));

  // an invalid upload is rejected and current data stays untouched
  const badFd = new FormData();
  badFd.append('file', new Blob(['not a sqlite database']), 'broken.db');
  const badUp = await fetch(base + '/api/backups/restore-upload', { method: 'POST', headers: { cookie }, body: badFd });
  assert.equal(badUp.status, 400);
  assert.ok((await api('/api/documents')).body.some((d: any) => d.id === after.body.id));
});

test('HTML export renders formatted blocks, escapes markup and inlines local images', async () => {
  const spaces = await api('/api/spaces');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const fd = new FormData();
  fd.append('file', new Blob([png], { type: 'image/png' }), 'pixel.png');
  const upRes = await fetch(base + '/api/uploads', { method: 'POST', headers: { cookie }, body: fd });
  assert.equal(upRes.status, 200);
  const uploaded: any = await upRes.json();
  const doc = await api('/api/documents', { body: { title: '导出 <测试> & 文档', spaceId: spaces.body[0].id, icon: '📖', pageStyle: { 'doc-color': '#1f1f1f' }, blocks: [
    { id: 'x-h1', type: 'heading', props: { level: 2 }, content: [{ type: 'text', text: '标题' }], children: [] },
    { id: 'x-p1', type: 'paragraph', props: {}, content: [
      { type: 'text', text: '粗体', styles: { bold: true } },
      { type: 'text', text: ' 与 <script>alert(1)</script> ', styles: {} },
      { type: 'link', href: 'https://example.com/a?x=1&y=2', content: [{ type: 'text', text: '链接', styles: {} }] },
      { type: 'link', href: 'javascript:alert(1)', content: [{ type: 'text', text: '坏链接', styles: {} }] },
    ], children: [] },
    { id: 'x-t1', type: 'checkListItem', props: { checked: true }, content: [{ type: 'text', text: '已完成任务' }], children: [] },
    { id: 'x-tab', type: 'table', props: {}, content: { type: 'tableContent', rows: [{ cells: [{ type: 'tableCell', content: [{ type: 'text', text: '单元格' }], props: {} }] }] }, children: [] },
    { id: 'x-img', type: 'image', props: { url: uploaded.url, caption: '像素' }, children: [] },
    { id: 'x-page', type: 'pageLink', props: { docId: 'x-child', title: '子页', description: '说明' }, children: [] },
  ] } });
  const res = await fetch(base + '/api/documents/' + doc.body.id + '/export/html', { headers: { cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/html/);
  assert.match(res.headers.get('content-disposition') || '', /attachment/);
  const html = await res.text();
  assert.match(html, /<h2>标题<\/h2>/);
  assert.match(html, /<strong>粗体<\/strong>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.ok(!html.includes('<script>alert(1)</script>'), 'raw HTML from document content must be escaped');
  assert.match(html, /href="https:\/\/example\.com\/a\?x=1&amp;y=2"/);
  assert.ok(!html.includes('javascript:alert'), 'unsafe links must be neutralised');
  assert.match(html, /<input type="checkbox" disabled checked>/);
  assert.match(html, /<td>单元格<\/td>/);
  assert.match(html, /src="data:image\/png;base64,/);
  assert.match(html, /class="page-card"/);
  assert.match(html, /background:#1f1f1f/);
  assert.ok(!html.includes('导出 <测试>'), 'document title should be escaped');
  assert.match(html, /<title>导出 &lt;测试&gt; &amp; 文档<\/title>/);
  const missing = await fetch(base + '/api/documents/not-a-real-doc/export/html', { headers: { cookie } });
  assert.equal(missing.status, 404);
  await api('/api/documents/' + doc.body.id, { method: 'DELETE' });
});
