import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { craftToDocument } from './craftImport.js';
import { loadSeedDocs } from './seed.js';
import { localizeBlockAssets, localizeUrl } from './assets.js';
import { fetchLinkPreview } from './linkPreview.js';
import { renderDocumentHtml } from './htmlExport.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.resolve(__dirname, '..');
const PROJECT_ROOT = path.resolve(SERVER_ROOT, '..');
try { process.loadEnvFile(path.join(PROJECT_ROOT, '.env')); } catch { /* no .env */ }

const DATA_DIR = process.env.DATA_DIR ? path.resolve(PROJECT_ROOT, process.env.DATA_DIR) : path.join(PROJECT_ROOT, 'data');
const WEB_DIST = process.env.WEB_DIST ? path.resolve(PROJECT_ROOT, process.env.WEB_DIST) : path.join(PROJECT_ROOT, 'web', 'dist');
const SEED_DIR = path.join(SERVER_ROOT, 'seed');
const TEMPLATES_DIR = path.join(SERVER_ROOT, 'templates');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const APP_PASSWORD = process.env.APP_PASSWORD || 'craftweb';
const COOKIE_NAME = 'cw_session';
const SESSION_MS = 1000 * 60 * 60 * 24 * 30;
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1';
const PORT = Number(process.env.PORT || 8788);
const HOST = process.env.HOST || '127.0.0.1';

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'craftweb.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec(`
  CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', icon TEXT NOT NULL DEFAULT '',
    cover TEXT NOT NULL DEFAULT '', space_id TEXT NOT NULL DEFAULT '', folder_id TEXT NOT NULL DEFAULT '',
    is_starred INTEGER NOT NULL DEFAULT 0, tags TEXT NOT NULL DEFAULT '[]', search_text TEXT NOT NULL DEFAULT '',
    blocks TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS folders (id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '', parent_id TEXT NOT NULL DEFAULT '', space_id TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS document_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
    blocks TEXT NOT NULL DEFAULT '[]', reason TEXT NOT NULL DEFAULT 'auto', created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_versions_doc ON document_versions(doc_id, created_at DESC);
`);

function ensureColumn(table: string, col: string, ddl: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as any[];
  if (!cols.some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl}`);
}
ensureColumn('documents', 'cover', "TEXT NOT NULL DEFAULT ''");
ensureColumn('documents', 'space_id', "TEXT NOT NULL DEFAULT ''");
ensureColumn('documents', 'folder_id', "TEXT NOT NULL DEFAULT ''");
ensureColumn('documents', 'is_starred', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('documents', 'pinned', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('documents', 'tags', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('documents', 'search_text', "TEXT NOT NULL DEFAULT ''");
ensureColumn('documents', 'page_style', "TEXT NOT NULL DEFAULT '{}'");
ensureColumn('documents', 'annotations', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('documents', 'table_styles', "TEXT NOT NULL DEFAULT '{}'");
ensureColumn('documents', 'parent_id', "TEXT NOT NULL DEFAULT ''");
ensureColumn('documents', 'deleted_at', 'INTEGER NOT NULL DEFAULT 0');

function ensureDefaultSpace(): string {
  const existing = db.prepare('SELECT id FROM spaces ORDER BY created_at LIMIT 1').get() as any;
  if (existing) return existing.id;
  const id = randomUUID();
  db.prepare('INSERT INTO spaces (id, name, icon, created_at) VALUES (?, ?, ?, ?)').run(id, '我的空间', '🏠', Date.now());
  return id;
}
let DEFAULT_SPACE_ID = ensureDefaultSpace();
db.prepare("UPDATE documents SET space_id = ? WHERE space_id IS NULL OR space_id = ''").run(DEFAULT_SPACE_ID);
db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());

const sha256hex = (s: string) => createHash('sha256').update(s).digest('hex');
const shortId = () => randomUUID().replace(/-/g, '').slice(0, 12);
const defaultBlocks = () => [{ id: shortId(), type: 'paragraph', props: {}, content: [], children: [] }];
const spaceExists = (id: string) => Boolean(db.prepare('SELECT 1 FROM spaces WHERE id = ?').get(id));
const folderExists = (id: string) => Boolean(db.prepare('SELECT 1 FROM folders WHERE id = ?').get(id));

function sanitizeCover(v: unknown): string | null {
  if (v === undefined) return undefined as any;
  if (typeof v !== 'string') return null;
  const s = v.trim().slice(0, 2000);
  if (s === '') return '';
  if (/^preset:[a-z0-9_-]+$/.test(s)) return s;
  if (/^\/uploads\/[A-Za-z0-9._-]+$/.test(s)) return s;
  if (/^https:\/\//.test(s)) return s;
  return null;
}

function normalizeTags(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const raw of v) {
    if (typeof raw !== 'string') continue;
    const t = raw.trim().slice(0, 32);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= 20) break;
  }
  return out;
}

function inlineText(c: any): string {
  if (!c) return '';
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(inlineText).join(' ');
  if (c.type === 'text') return String(c.text || '');
  if (c.type === 'mathInline') return String(c.props?.latex || '');
  if (c.type === 'tableContent' && Array.isArray(c.rows)) {
    return c.rows.map((r: any) => (r.cells || []).map((cell: any) => inlineText(Array.isArray(cell) ? cell : (cell?.content || []))).join(' ')).join('\n');
  }
  if (c.content) return inlineText(c.content);
  return '';
}

function blocksText(blocks: any[]): string {
  let out = '';
  const walk = (arr: any[]) => {
    for (const b of arr || []) {
      if (!b) continue;
      if (typeof b.content === 'string') out += b.content + '\n';
      else if (b.content) out += inlineText(b.content) + '\n';
      if (b.type === 'bookmark') out += [b.props?.title, b.props?.description].filter(Boolean).join(' ') + '\n';
      if (b.type === 'pageLink') out += (b.props?.title || '') + '\n';
      if (Array.isArray(b.children)) walk(b.children);
    }
  };
  walk(blocks);
  return out.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function extractPreview(blocksJson: string): string {
  try {
    const parsed = JSON.parse(blocksJson);
    const blocks = Array.isArray(parsed) ? parsed : [];
    return blocksText(blocks).replace(/\s+/g, ' ').trim().slice(0, 120);
  } catch { return ''; }
}

function previewBlocksFromJson(blocksJson: string): any[] {
  try {
    const parsed = JSON.parse(blocksJson);
    return Array.isArray(parsed) ? parsed.slice(0, 12).map((b) => slimPreviewValue(b, 0)) : [];
  } catch { return []; }
}

function slimPreviewValue(v: any, depth: number): any {
  if (typeof v === 'string') return v.length > 600 ? v.slice(0, 600) : v;
  if (Array.isArray(v)) return depth > 8 ? [] : v.slice(0, 8).map((x) => slimPreviewValue(x, depth + 1));
  if (!v || typeof v !== 'object') return v;
  if (depth > 8) return v;
  const out: any = {};
  for (const [k, val] of Object.entries(v)) {
    if (k === 'url' && typeof val === 'string' && val.startsWith('data:') && val.length > 1000) continue;
    out[k] = slimPreviewValue(val, depth + 1);
  }
  return out;
}

type DocOpts = { id?: string; spaceId?: string; folderId?: string; parentId?: string; cover?: string; tags?: string[]; isStarred?: boolean; pinned?: boolean; pageStyle?: Record<string, string>; tableStyles?: Record<string, TableStyle> };
type Annotation = { id: string; kind: 'comment' | 'reaction'; quote: string; blockId?: string; text?: string; emoji?: string; createdAt: number };
type TableStyle = { border?: string; stripe?: string; radius?: string };
type DocRow = { id: string; title: string; icon: string; cover: string; space_id: string; folder_id: string; is_starred: number; pinned: number; parent_id: string; tags: string; search_text: string; page_style: string; annotations?: string; table_styles?: string; blocks: string; created_at: number; updated_at: number; deleted_at?: number };
type Doc = { id: string; title: string; icon: string; cover: string; spaceId: string; folderId: string; isStarred: boolean; pinned: boolean; parentId?: string; deletedAt?: number; tags: string[]; pageStyle: Record<string, string>; annotations: Annotation[]; tableStyles: Record<string, TableStyle>; blocks: any[]; createdAt: number; updatedAt: number };

function sanitizePageStyle(input: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  const obj = input as Record<string, unknown>;
  const colorRe = /^#[0-9a-fA-F]{3,8}( #[0-9a-fA-F]{3,8})?$/;
  const font = obj['font-family'];
  if (typeof font === 'string' && ['system', 'system-mono', 'system-serif', 'system-rounded', 'rounded', 'serif'].includes(font)) out['font-family'] = font;
  for (const key of ['background-color', 'color', 'card-assets', 'backdrop']) {
    const v = obj[key];
    if (typeof v === 'string' && colorRe.test(v.trim())) out[key] = v.trim();
  }
  for (const key of ['page-bg', 'doc-color', 'text-color']) {
    const v = obj[key];
    if (typeof v === 'string' && colorRe.test(v.trim())) out[key] = v.trim();
  }
  const sep = obj['separator-style'];
  if (typeof sep === 'string' && /^[a-z-]{1,24}$/.test(sep)) out['separator-style'] = sep;
  const theme = obj['theme-id'];
  if (typeof theme === 'string') out['theme-id'] = theme.slice(0, 60);
  const width = obj['page-width'];
  if (width === 'regular' || width === 'wide') out['page-width'] = width;
  const spacing = obj['spacing'];
  if (spacing === 'classic' || spacing === 'dynamic') out['spacing'] = spacing;
  const preset = obj['style-preset'];
  if (typeof preset === 'string' && /^[a-z0-9-]{1,24}$/.test(preset)) out['style-preset'] = preset;
  const bgImg = obj['page-bg-image'];
  if (typeof bgImg === 'string' && /^\/uploads\/[A-Za-z0-9._-]+$/.test(bgImg)) out['page-bg-image'] = bgImg;
  return out;
}

/** 把 Craft 模板自带的 theme-id 映射成可还原的页面样式（目前基于实测的 Reading List 主题）。 */
function sanitizeAnnotations(input: unknown): Annotation[] {
  if (!Array.isArray(input)) return [];
  const out: Annotation[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const a = raw as Record<string, unknown>;
    const kind = a.kind === 'reaction' ? 'reaction' : a.kind === 'comment' ? 'comment' : null;
    if (!kind) continue;
    const quote = typeof a.quote === 'string' ? a.quote.trim().slice(0, 400) : '';
    if (!quote) continue;
    const text = kind === 'comment' && typeof a.text === 'string' ? a.text.trim().slice(0, 2000) : '';
    const emoji = kind === 'reaction' && typeof a.emoji === 'string' ? a.emoji.trim().slice(0, 16) : '';
    if (kind === 'comment' && !text) continue;
    if (kind === 'reaction' && !emoji) continue;
    const id = typeof a.id === 'string' && a.id.trim() ? a.id.trim().slice(0, 80) : randomUUID();
    const blockId = typeof a.blockId === 'string' ? a.blockId.trim().slice(0, 80) : '';
    const createdAt = Number.isFinite(Number(a.createdAt)) ? Number(a.createdAt) : Date.now();
    const item: Annotation = { id, kind, quote, createdAt };
    if (blockId) item.blockId = blockId;
    if (text) item.text = text;
    if (emoji) item.emoji = emoji;
    out.push(item);
    if (out.length >= 300) break;
  }
  return out;
}
function parseAnnotations(s: string | null | undefined): Annotation[] {
  try { return sanitizeAnnotations(JSON.parse(s || '[]')); } catch { return []; }
}
function sanitizeTableStyles(input: unknown): Record<string, TableStyle> {
  const out: Record<string, TableStyle> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  let count = 0;
  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const id = key.trim().slice(0, 80);
    if (!id) continue;
    const obj = raw as Record<string, unknown>;
    const style: TableStyle = {};
    if (['grid', 'rows', 'none'].includes(String(obj.border))) style.border = String(obj.border);
    if (['off', 'on'].includes(String(obj.stripe))) style.stripe = String(obj.stripe);
    if (['square', 'rounded'].includes(String(obj.radius))) style.radius = String(obj.radius);
    if (Object.keys(style).length) { out[id] = style; count += 1; }
    if (count >= 500) break;
  }
  return out;
}
function parseTableStyles(s: string | null | undefined): Record<string, TableStyle> {
  try { return sanitizeTableStyles(JSON.parse(s || '{}')); } catch { return {}; }
}

function applyTemplateTheme(ps: Record<string, string>): Record<string, string> {
  const theme = String(ps['theme-id'] || '');
  const out: Record<string, string> = { ...ps };
  if (theme.startsWith('D38B5BA8')) {
    out['style-preset'] = 'geometric';
    out['doc-color'] = '#efedf1';
    out['text-color'] = '#2c2d30';
    out['page-bg'] = '#e7e6ea';
    out['font-family'] = 'system-mono';
    out['separator-style'] = 'doodle';
    delete out['background-color'];
  }
  return out;
}
function parseMaybeObj(v: unknown): Record<string, any> {
  if (typeof v === 'string') { try { const x = JSON.parse(v); return x && typeof x === 'object' ? x : {}; } catch { return {}; } }
  return v && typeof v === 'object' ? (v as any) : {};
}
function parsePageStyle(v: unknown): Record<string, string> {
  try { const parsed = typeof v === 'string' ? JSON.parse(v || '{}') : v; return sanitizePageStyle(parsed); } catch { return {}; }
}

function parseTags(s: string | null | undefined): string[] {
  try { const x = JSON.parse(s || '[]'); return Array.isArray(x) ? x.filter((t) => typeof t === 'string') : []; } catch { return []; }
}

function rowToDoc(row: DocRow): Doc {
  let blocks: any[] = [];
  try { const parsed = JSON.parse(row.blocks || '[]'); blocks = Array.isArray(parsed) ? parsed : []; } catch { blocks = []; }
  return {
    id: row.id, title: row.title, icon: row.icon, cover: row.cover || '',
    spaceId: row.space_id || DEFAULT_SPACE_ID, folderId: row.folder_id || '', parentId: row.parent_id || '',
    deletedAt: row.deleted_at || 0,
    isStarred: Boolean(row.is_starred), pinned: Boolean(row.pinned), tags: parseTags(row.tags),
    pageStyle: parsePageStyle(row.page_style), annotations: parseAnnotations(row.annotations), tableStyles: parseTableStyles(row.table_styles), blocks, createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function toMeta(row: DocRow) {
  return {
    id: row.id, title: row.title, icon: row.icon, cover: row.cover || '',
    spaceId: row.space_id || DEFAULT_SPACE_ID, folderId: row.folder_id || '', parentId: row.parent_id || '',
    deletedAt: row.deleted_at || 0,
    isStarred: Boolean(row.is_starred), pinned: Boolean(row.pinned), tags: parseTags(row.tags),
    createdAt: row.created_at, updatedAt: row.updated_at, preview: extractPreview(row.blocks),
    pageStyle: parsePageStyle(row.page_style), previewBlocks: previewBlocksFromJson(row.blocks),
  };
}

function insertDoc(title: string, blocks: any[], icon = '', opts: DocOpts = {}): Doc {
  const id = opts.id || randomUUID();
  const now = Date.now();
  const finalBlocks = Array.isArray(blocks) && blocks.length ? blocks : defaultBlocks();
  const finalTitle = title || '未命名文档';
  const spaceId = opts.spaceId && spaceExists(opts.spaceId) ? opts.spaceId : DEFAULT_SPACE_ID;
  const folderId = opts.folderId && folderExists(opts.folderId) ? opts.folderId : '';
  const tags = normalizeTags(opts.tags || []);
  const search = blocksText(finalBlocks).slice(0, 200000);
  const pageStyle = sanitizePageStyle(opts.pageStyle || {});
  const tableStyles = sanitizeTableStyles(opts.tableStyles || {});
  db.prepare('INSERT INTO documents (id, title, icon, cover, space_id, folder_id, parent_id, is_starred, pinned, tags, search_text, page_style, table_styles, blocks, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, finalTitle, icon.slice(0, 24), opts.cover || '', spaceId, folderId, opts.parentId || '', opts.isStarred ? 1 : 0, opts.pinned ? 1 : 0, JSON.stringify(tags), search, JSON.stringify(pageStyle), JSON.stringify(tableStyles), JSON.stringify(finalBlocks), now, now);
  return { id, title: finalTitle, icon: icon.slice(0, 24), cover: opts.cover || '', spaceId, folderId, parentId: opts.parentId || '', isStarred: Boolean(opts.isStarred), pinned: Boolean(opts.pinned), tags, pageStyle, annotations: [], tableStyles, blocks: finalBlocks, createdAt: now, updatedAt: now };
}

function cwBlockInlineText(b: any): string {
  const c = b?.content;
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return '';
  return c.map((x: any) => typeof x === 'string' ? x : String(x?.text || '')).join('');
}

/** Turn Craft pageCard blocks (already converted to pageLink with children) into real sub-documents. */
async function materializePageCards(blocks: any[], spaceId: string, folderId: string): Promise<void> {
  for (const b of blocks || []) {
    if (!b || !Array.isArray(b.children) || b.children.length === 0) continue;
    if (b.type === 'pageLink') {
      await materializePageCards(b.children, spaceId, folderId);
      const title = String(b.props?.title || '未命名页面').trim() || '未命名页面';
      const sub = insertDoc(title, b.children, '', { spaceId, folderId });
      b.props = { ...(b.props || {}), docId: sub.id, title };
      b.children = [];
    } else {
      await materializePageCards(b.children, spaceId, folderId);
    }
  }
}


/** Mark pageLink targets as child documents of the document containing the card. Returns how many parents changed. */
function linkChildDocs(blocks: any[], parentId: string): number {
  let changed = 0;
  const update = db.prepare("UPDATE documents SET parent_id = ? WHERE id = ? AND (parent_id IS NULL OR parent_id = '') AND deleted_at = 0");
  for (const b of blocks || []) {
    if (b?.type === 'pageLink' && b?.props?.docId) {
      const childId = String(b.props.docId);
      if (childId && childId !== parentId) {
        const res = update.run(parentId, childId);
        changed += Number(res.changes || 0);
        try {
          const row = db.prepare('SELECT blocks FROM documents WHERE id = ?').get(childId) as { blocks?: string } | undefined;
          if (row?.blocks) { const childBlocks = JSON.parse(row.blocks); if (Array.isArray(childBlocks)) changed += linkChildDocs(childBlocks, childId); }
        } catch { /* ignore nested lookup */ }
      }
    }
    if (Array.isArray(b?.children) && b.children.length) changed += linkChildDocs(b.children, parentId);
  }
  return changed;
}

/** Backfill parent_id for existing imported pageCards (Craft embeds child page content inside the parent block). */
function backfillParentIds(): void {
  const rows = db.prepare('SELECT id, blocks FROM documents WHERE deleted_at = 0').all() as { id: string; blocks: string }[];
  for (const row of rows) {
    try { const blocks = JSON.parse(row.blocks || '[]'); if (Array.isArray(blocks)) linkChildDocs(blocks, row.id); } catch { /* ignore */ }
  }
}

/** Collect all descendant document ids of a page (breadth-first, cycle-safe). */
function collectDescendantIds(rootId: string): string[] {
  const rows = db.prepare('SELECT id, parent_id FROM documents').all() as { id: string; parent_id: string }[];
  const childrenByParent = new Map<string, string[]>();
  for (const r of rows) {
    const p = r.parent_id || '';
    if (!p) continue;
    const list = childrenByParent.get(p);
    if (list) list.push(r.id); else childrenByParent.set(p, [r.id]);
  }
  const out: string[] = [];
  const seen = new Set<string>([rootId]);
  const queue = [rootId];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const cid of childrenByParent.get(cur) || []) {
      if (seen.has(cid)) continue;
      seen.add(cid); out.push(cid); queue.push(cid);
    }
  }
  return out;
}

const VERSION_INTERVAL_MS = 5 * 60 * 1000;
const MAX_VERSIONS_PER_DOC = 50;

/** Snapshot the current title + blocks of a document into version history. */
function saveVersion(docId: string, reason = 'auto', force = false): number | null {
  const row = db.prepare('SELECT title, blocks FROM documents WHERE id = ? AND deleted_at = 0').get(docId) as { title: string; blocks: string } | undefined;
  if (!row) return null;
  const now = Date.now();
  if (!force) {
    const last = db.prepare('SELECT created_at FROM document_versions WHERE doc_id = ? ORDER BY created_at DESC LIMIT 1').get(docId) as { created_at: number } | undefined;
    if (last && now - last.created_at < VERSION_INTERVAL_MS) return null;
  }
  const res = db.prepare('INSERT INTO document_versions (doc_id, title, blocks, reason, created_at) VALUES (?, ?, ?, ?, ?)').run(docId, row.title, row.blocks, reason, now);
  const extra = db.prepare('SELECT id FROM document_versions WHERE doc_id = ? ORDER BY created_at DESC, id DESC LIMIT -1 OFFSET ?').all(docId, MAX_VERSIONS_PER_DOC) as { id: number }[];
  if (extra.length) {
    const del = db.prepare('DELETE FROM document_versions WHERE id = ?');
    for (const v of extra) del.run(v.id);
  }
  return Number(res.lastInsertRowid);
}

function listVersions(docId: string) {
  const rows = db.prepare('SELECT id, title, blocks, reason, created_at FROM document_versions WHERE doc_id = ? ORDER BY created_at DESC, id DESC').all(docId) as { id: number; title: string; blocks: string; reason: string; created_at: number }[];
  return rows.map((r) => {
    let count = 0;
    try { count = blocksText(JSON.parse(r.blocks || '[]')).length; } catch { count = 0; }
    return { id: r.id, docId, title: r.title, reason: r.reason, createdAt: r.created_at, textLength: count };
  });
}

const MAX_BACKUPS = 10;
function listBackups() {
  try {
    return fs.readdirSync(BACKUP_DIR)
      .filter((name) => /^craftweb-\d{8}-\d{6}(-\d+)?\.db$/.test(name))
      .map((name) => { const st = fs.statSync(path.join(BACKUP_DIR, name)); return { name, size: st.size, createdAt: st.mtimeMs }; })
      .sort((a, b) => b.createdAt - a.createdAt);
  } catch { return []; }
}
function pruneBackups() {
  const all = listBackups();
  for (const old of all.slice(MAX_BACKUPS)) {
    try { fs.rmSync(path.join(BACKUP_DIR, old.name)); } catch { /* ignore */ }
  }
}
function createBackup(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  let name = `craftweb-${stamp}.db`;
  let i = 1;
  while (fs.existsSync(path.join(BACKUP_DIR, name))) name = `craftweb-${stamp}-${i++}.db`;
  const dest = path.join(BACKUP_DIR, name);
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  pruneBackups();
  return name;
}
function ensureDailyBackup() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const dayPrefix = `craftweb-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-`;
  if (!listBackups().some((b) => b.name.startsWith(dayPrefix))) {
    try { createBackup(); } catch (e) { console.error('[backup] daily backup failed', e); }
  }
}
ensureDailyBackup();
const backupTimer = setInterval(ensureDailyBackup, 60 * 60 * 1000);
backupTimer.unref?.();

function validateBackupFile(fp: string) {
  const check = new DatabaseSync(fp, { readOnly: true });
  try {
    const integrity = check.prepare('PRAGMA integrity_check').get() as any;
    const status = integrity ? Object.values(integrity)[0] : '';
    if (status !== 'ok') throw new Error('备份文件已损坏，无法恢复');
    const tables = (check.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as any[]).map((r) => r.name);
    if (!tables.includes('documents')) throw new Error('不是有效的 Craft Web 备份（缺少 documents 表）');
    const cols = (check.prepare('PRAGMA table_info(documents)').all() as any[]).map((c) => c.name);
    for (const c of ['id', 'title', 'blocks', 'created_at', 'updated_at']) {
      if (!cols.includes(c)) throw new Error('备份结构不兼容，缺少字段 ' + c);
    }
  } finally { check.close(); }
}

/** Restore a back-up in place: keep sessions, replace content tables inside one transaction. */
function restoreFromBackup(fp: string) {
  validateBackupFile(fp);
  const safetyBackup = createBackup();
  const tables = ['documents', 'document_versions', 'folders', 'spaces', 'meta'];
  db.exec(`ATTACH DATABASE '${fp.replace(/'/g, "''")}' AS restore_src`);
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const table of tables) {
        const liveCols = (db.prepare(`PRAGMA main.table_info(${table})`).all() as any[]).map((c) => c.name);
        const srcCols = (db.prepare(`PRAGMA restore_src.table_info(${table})`).all() as any[]).map((c) => c.name);
        if (!srcCols.length) {
          if (table === 'documents') throw new Error('备份缺少 documents 表');
          continue;
        }
        const common = liveCols.filter((c) => srcCols.includes(c));
        if (!common.length) continue;
        const list = common.map((c) => '"' + c + '"').join(', ');
        db.exec(`DELETE FROM main."${table}"`);
        db.exec(`INSERT INTO main."${table}" (${list}) SELECT ${list} FROM restore_src."${table}"`);
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  } finally { try { db.exec('DETACH DATABASE restore_src'); } catch { /* ignore */ } }
  DEFAULT_SPACE_ID = ensureDefaultSpace();
  db.prepare("UPDATE documents SET space_id = ? WHERE space_id IS NULL OR space_id = ''").run(DEFAULT_SPACE_ID);
  const documents = (db.prepare('SELECT COUNT(*) AS c FROM documents WHERE deleted_at = 0').get() as any).c;
  return { safetyBackup, documents };
}

/** Rewrite in-app document references (pageLink.docId and inline doc links) to duplicated document ids. */
function rewriteDocRefs(value: any, idMap: Map<string, string>): any {
  if (Array.isArray(value)) return value.map((v) => rewriteDocRefs(v, idMap));
  if (!value || typeof value !== 'object') return value;
  const copy: any = { ...value };
  if (copy.props && typeof copy.props === 'object' && typeof copy.props.docId === 'string' && idMap.has(copy.props.docId)) {
    copy.props = { ...copy.props, docId: idMap.get(copy.props.docId) };
  }
  if (typeof copy.href === 'string') {
    for (const prefix of ['craftweb://doc/', 'https://craft.local/doc/', '/doc/']) {
      if (!copy.href.startsWith(prefix)) continue;
      const rest = copy.href.slice(prefix.length);
      const cut = rest.search(/[?#]/);
      const oldId = cut >= 0 ? rest.slice(0, cut) : rest;
      if (idMap.has(oldId)) copy.href = prefix + idMap.get(oldId) + (cut >= 0 ? rest.slice(cut) : '');
      break;
    }
  }
  for (const key of ['content', 'children']) {
    if (key in copy && copy[key] && typeof copy[key] === 'object') copy[key] = rewriteDocRefs(copy[key], idMap);
  }
  return copy;
}

function seedIfNeeded() {
  const seeded = db.prepare("SELECT value FROM meta WHERE key = 'seeded'").get();
  if (seeded) return;
  const count = Number((db.prepare('SELECT COUNT(*) AS c FROM documents').get() as any).c || 0);
  if (count === 0) {
    const docs = loadSeedDocs(SEED_DIR);
    for (const d of docs) insertDoc(d.title, d.blocks);
    console.log(`[seed] inserted ${docs.length} documents`);
  }
  db.prepare("INSERT INTO meta (key, value) VALUES ('seeded', '1') ON CONFLICT(key) DO UPDATE SET value = excluded.value").run();
}
seedIfNeeded();
backfillParentIds();

// ---------- Official template index (server/templates) ----------
const CATEGORY_ICON: Record<string, string> = {
  'Personal': '🏠', 'Documentation': '📄', 'Meetings': '🤝', 'Students': '🎓', 'Self-Improvement': '🌱',
  'People of Craft': '✨', 'Collect Everything': '📦', 'Friends And Family': '❤️',
  'HR and People Teams': '👥', 'Teams': '🧑‍🤝‍🧑', 'Design': '🎨', 'Product': '🧩', 'Marketing': '📣',
};
type TemplateInfo = { id: string; name: string; category: string; icon: string; blockCount: number };
const templateIndex = new Map<string, { info: TemplateInfo; file: string }>();
(function scanTemplates() {
  if (!fs.existsSync(TEMPLATES_DIR)) return;
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { walk(p); continue; }
      if (!ent.name.endsWith('.json') || ent.name === 'metadata.json' || ent.name === 'index.json') continue;
      try {
        const data = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (!data || !Array.isArray(data.subBlocks)) continue;
        const id = path.relative(TEMPLATES_DIR, p).replace(/\.json$/, '');
        const segs = id.split(path.sep);
        const category = segs.length > 1 ? segs[0] : '其他';
        const fallback = segs[segs.length - 1];
        const name = String(data.text || data.content || fallback).replace(/\s+/g, ' ').trim().slice(0, 80) || fallback;
        let count = 0;
        const cnt = (arr: any[]) => { for (const b of arr || []) { count++; if (Array.isArray(b?.subBlocks)) cnt(b.subBlocks); } };
        cnt(data.subBlocks);
        templateIndex.set(id, { info: { id, name, category, icon: CATEGORY_ICON[category] || '📄', blockCount: count }, file: p });
      } catch { /* skip broken template */ }
    }
  };
  walk(TEMPLATES_DIR);
})();

function extractRootCover(root: any): string {
  let p = root?.properties;
  if (typeof p === 'string') { try { p = JSON.parse(p); } catch { p = {}; } }
  if (!p || typeof p !== 'object') return '';
  if (String(p.coverImageEnabled) !== 'true') return '';
  return String(p.coverImageValueKey || p.coverImageRawUrl || '');
}

function getSession(request: FastifyRequest): boolean {
  const token = request.cookies?.[COOKIE_NAME];
  if (!token) return false;
  const row = db.prepare('SELECT expires_at FROM sessions WHERE token_hash = ?').get(sha256hex(token)) as { expires_at: number } | undefined;
  if (!row) return false;
  if (row.expires_at < Date.now()) { db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256hex(token)); return false; }
  return true;
}

async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  if (!getSession(request)) return reply.code(401).send({ error: 'unauthorized' });
}

function createSession(reply: FastifyReply) {
  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare('INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)').run(sha256hex(token), now, now + SESSION_MS);
  reply.setCookie(COOKIE_NAME, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: COOKIE_SECURE, maxAge: SESSION_MS / 1000 });
}

const MIME: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.json': 'application/json', '.zip': 'application/zip',
};

function isDescendantFolder(candidateParent: string, folderId: string): boolean {
  let cur = candidateParent;
  let guard = 0;
  while (cur && guard++ < 100) {
    if (cur === folderId) return true;
    const row = db.prepare('SELECT parent_id FROM folders WHERE id = ?').get(cur) as { parent_id: string } | undefined;
    if (!row) break;
    cur = row.parent_id || '';
  }
  return false;
}

async function main() {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' }, bodyLimit: 30 * 1024 * 1024 });
  await app.register(fastifyCookie);
  await app.register(fastifyMultipart, { limits: { fileSize: 30 * 1024 * 1024, files: 1 } });

  if (APP_PASSWORD === 'craftweb') {
    app.log.warn('APP_PASSWORD is the default ("craftweb"). Set a strong password in .env before exposing this server.');
  }

  app.get('/api/health', async () => ({ ok: true, app: 'craft-web', time: new Date().toISOString() }));
  app.get('/api/me', async (request) => ({ authenticated: getSession(request) }));

  app.post('/api/login', async (request, reply) => {
    const body = (request.body || {}) as any;
    if (typeof body.password !== 'string' || !body.password) return reply.code(400).send({ error: '请输入密码' });
    const a = createHash('sha256').update(body.password).digest();
    const b = createHash('sha256').update(APP_PASSWORD).digest();
    if (!timingSafeEqual(a, b)) return reply.code(401).send({ error: '密码错误' });
    createSession(reply);
    return { ok: true };
  });

  app.post('/api/logout', async (request, reply) => {
    const token = request.cookies?.[COOKIE_NAME];
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256hex(token));
    reply.clearCookie(COOKIE_NAME, { path: '/' });
    return { ok: true };
  });

  // ---------- spaces ----------
  app.get('/api/spaces', { preHandler: requireAuth }, async () => {
    const rows = db.prepare('SELECT id, name, icon, created_at FROM spaces ORDER BY created_at').all() as any[];
    return rows.map((r) => ({ id: r.id, name: r.name, icon: r.icon, createdAt: r.created_at }));
  });
  app.post('/api/spaces', { preHandler: requireAuth }, async (request, reply) => {
    const body = (request.body || {}) as any;
    const name = String(body.name || '').trim().slice(0, 60);
    if (!name) return reply.code(400).send({ error: '空间名称不能为空' });
    const id = randomUUID();
    const icon = typeof body.icon === 'string' && body.icon ? body.icon.slice(0, 16) : '📁';
    const now = Date.now();
    db.prepare('INSERT INTO spaces (id, name, icon, created_at) VALUES (?, ?, ?, ?)').run(id, name, icon, now);
    return reply.code(201).send({ id, name, icon, createdAt: now });
  });
  app.put('/api/spaces/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body || {}) as any;
    if (!spaceExists(id)) return reply.code(404).send({ error: '空间不存在' });
    const sets: string[] = []; const vals: any[] = [];
    if (typeof body.name === 'string' && body.name.trim()) { sets.push('name = ?'); vals.push(body.name.trim().slice(0, 60)); }
    if (typeof body.icon === 'string') { sets.push('icon = ?'); vals.push(body.icon.slice(0, 16)); }
    if (!sets.length) return { ok: true };
    vals.push(id);
    db.prepare(`UPDATE spaces SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
    return { ok: true };
  });

  // ---------- folders ----------
  app.get('/api/folders', { preHandler: requireAuth }, async () => {
    const rows = db.prepare('SELECT id, name, icon, parent_id, space_id, created_at, updated_at FROM folders ORDER BY created_at').all() as any[];
    return rows.map((r) => ({ id: r.id, name: r.name, icon: r.icon, parentId: r.parent_id || '', spaceId: r.space_id, createdAt: r.created_at, updatedAt: r.updated_at }));
  });
  app.post('/api/folders', { preHandler: requireAuth }, async (request, reply) => {
    const body = (request.body || {}) as any;
    const name = String(body.name || '').trim().slice(0, 60);
    if (!name) return reply.code(400).send({ error: '文件夹名称不能为空' });
    const spaceId = typeof body.spaceId === 'string' && spaceExists(body.spaceId) ? body.spaceId : DEFAULT_SPACE_ID;
    let parentId = typeof body.parentId === 'string' ? body.parentId : '';
    if (parentId) {
      const p = db.prepare('SELECT space_id FROM folders WHERE id = ?').get(parentId) as any;
      if (!p || p.space_id !== spaceId) parentId = '';
    }
    const id = randomUUID(); const now = Date.now();
    db.prepare('INSERT INTO folders (id, name, icon, parent_id, space_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, name, typeof body.icon === 'string' ? body.icon.slice(0, 16) : '📁', parentId, spaceId, now, now);
    return reply.code(201).send({ id, name, icon: typeof body.icon === 'string' ? body.icon.slice(0, 16) : '📁', parentId, spaceId, createdAt: now, updatedAt: now });
  });
  app.put('/api/folders/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body || {}) as any;
    const row = db.prepare('SELECT * FROM folders WHERE id = ?').get(id) as any;
    if (!row) return reply.code(404).send({ error: '文件夹不存在' });
    const sets: string[] = ['updated_at = ?']; const vals: any[] = [Date.now()];
    if (typeof body.name === 'string' && body.name.trim()) { sets.push('name = ?'); vals.push(body.name.trim().slice(0, 60)); }
    if (typeof body.icon === 'string') { sets.push('icon = ?'); vals.push(body.icon.slice(0, 16)); }
    if (typeof body.parentId === 'string') {
      const pid = body.parentId;
      if (pid) {
        const p = db.prepare('SELECT space_id FROM folders WHERE id = ?').get(pid) as any;
        if (!p || p.space_id !== row.space_id || pid === id || isDescendantFolder(pid, id)) return reply.code(400).send({ error: '无效的父文件夹' });
      }
      sets.push('parent_id = ?'); vals.push(pid);
    }
    vals.push(id);
    db.prepare(`UPDATE folders SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
    return { ok: true };
  });
  app.delete('/api/folders/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare('SELECT * FROM folders WHERE id = ?').get(id) as any;
    if (!row) return reply.code(404).send({ error: '文件夹不存在' });
    try {
      db.exec('BEGIN');
      db.prepare('UPDATE folders SET parent_id = ? WHERE parent_id = ?').run(row.parent_id || '', id);
      db.prepare('UPDATE documents SET folder_id = ? WHERE folder_id = ?').run(row.parent_id || '', id);
      db.prepare('DELETE FROM folders WHERE id = ?').run(id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return { ok: true };
  });

  // ---------- documents ----------
  app.get('/api/documents', { preHandler: requireAuth }, async () => {
    const rows = db.prepare('SELECT * FROM documents WHERE deleted_at = 0 ORDER BY pinned DESC, updated_at DESC').all() as unknown as DocRow[];
    return rows.map(toMeta);
  });

  app.post('/api/documents', { preHandler: requireAuth }, async (request, reply) => {
    const body = (request.body || {}) as any;
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : '未命名文档';
    const blocks = Array.isArray(body.blocks) ? body.blocks : defaultBlocks();
    const icon = typeof body.icon === 'string' ? body.icon.slice(0, 24) : '';
    const cover = body.cover === undefined ? '' : sanitizeCover(body.cover);
    if (cover === null) return reply.code(400).send({ error: '无效的封面' });
    const spaceId = typeof body.spaceId === 'string' && spaceExists(body.spaceId) ? body.spaceId : DEFAULT_SPACE_ID;
    const folderId = typeof body.folderId === 'string' && folderExists(body.folderId) ? body.folderId : '';
    const doc = insertDoc(title, blocks, icon, { spaceId, folderId, cover, tags: normalizeTags(body.tags), isStarred: body.isStarred === true, pageStyle: sanitizePageStyle(body.pageStyle) });
    linkChildDocs(blocks, doc.id);
    return reply.code(201).send(doc);
  });

  app.get('/api/documents/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare('SELECT * FROM documents WHERE id = ? AND deleted_at = 0').get(id) as unknown as DocRow | undefined;
    if (!row) return reply.code(404).send({ error: 'not found' });
    return rowToDoc(row);
  });

  app.put('/api/documents/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body || {}) as any;
    const row = db.prepare('SELECT id FROM documents WHERE id = ? AND deleted_at = 0').get(id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    if (body.blocks !== undefined && !Array.isArray(body.blocks)) return reply.code(400).send({ error: 'blocks must be an array' });
    const now = Date.now();
    // Keep a throttled snapshot of the previous content before applying an edit.
    if (Array.isArray(body.blocks)) saveVersion(id, 'auto');
    const sets: string[] = ['updated_at = ?']; const values: any[] = [now];
    if (typeof body.title === 'string') { sets.push('title = ?'); values.push(body.title); }
    if (typeof body.icon === 'string') { sets.push('icon = ?'); values.push(body.icon.slice(0, 24)); }
    if (body.cover !== undefined) { const cover = sanitizeCover(body.cover); if (cover === null) return reply.code(400).send({ error: '无效的封面' }); sets.push('cover = ?'); values.push(cover); }
    if (typeof body.isStarred === 'boolean') { sets.push('is_starred = ?'); values.push(body.isStarred ? 1 : 0); }
    if (typeof body.pinned === 'boolean') { sets.push('pinned = ?'); values.push(body.pinned ? 1 : 0); }
    if (Array.isArray(body.tags)) { sets.push('tags = ?'); values.push(JSON.stringify(normalizeTags(body.tags))); }
    if (body.pageStyle !== undefined) { sets.push('page_style = ?'); values.push(JSON.stringify(sanitizePageStyle(body.pageStyle))); }
    if (body.annotations !== undefined) { sets.push('annotations = ?'); values.push(JSON.stringify(sanitizeAnnotations(body.annotations))); }
    if (body.tableStyles !== undefined) { sets.push('table_styles = ?'); values.push(JSON.stringify(sanitizeTableStyles(body.tableStyles))); }
    if (typeof body.spaceId === 'string' && spaceExists(body.spaceId)) { sets.push('space_id = ?'); values.push(body.spaceId); }
    if (typeof body.folderId === 'string' && (body.folderId === '' || folderExists(body.folderId))) { sets.push('folder_id = ?'); values.push(body.folderId); }
    if (Array.isArray(body.blocks)) { sets.push('blocks = ?'); values.push(JSON.stringify(body.blocks)); sets.push('search_text = ?'); values.push(blocksText(body.blocks).slice(0, 200000)); }
    values.push(id);
    db.prepare(`UPDATE documents SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    let parentsChanged = 0;
    if (Array.isArray(body.blocks)) parentsChanged = linkChildDocs(body.blocks, id);
    return { ok: true, id, updatedAt: now, parentsChanged };
  });

  app.delete('/api/documents/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const exists = db.prepare('SELECT 1 FROM documents WHERE id = ? AND deleted_at = 0').get(id);
    if (!exists) return reply.code(404).send({ error: 'not found' });
    const ids = [id, ...collectDescendantIds(id)];
    const now = Date.now();
    const mark = db.prepare('UPDATE documents SET deleted_at = ? WHERE id = ? AND deleted_at = 0');
    db.exec('BEGIN');
    try {
      for (const did of ids) mark.run(now, did);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return { ok: true, deleted: ids.length, deletedIds: ids, trashed: true, deletedAt: now };
  });

  app.get('/api/trash', { preHandler: requireAuth }, async () => {
    const rows = db.prepare('SELECT * FROM documents WHERE deleted_at > 0 ORDER BY deleted_at DESC').all() as unknown as DocRow[];
    return rows.map((r) => ({ ...toMeta(r), deletedAt: r.deleted_at || 0 }));
  });

  app.post('/api/trash/:id/restore', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const root = db.prepare('SELECT * FROM documents WHERE id = ? AND deleted_at > 0').get(id) as unknown as DocRow | undefined;
    if (!root) return reply.code(404).send({ error: '回收站中未找到该文档' });
    const batch = root.deleted_at || 0;
    const descendants = collectDescendantIds(id).filter((cid) => {
      const r = db.prepare('SELECT deleted_at FROM documents WHERE id = ?').get(cid) as { deleted_at?: number } | undefined;
      return r && (r.deleted_at || 0) === batch;
    });
    const ids = [id, ...descendants];
    const restore = db.prepare('UPDATE documents SET deleted_at = 0 WHERE id = ?');
    let parentOrphaned = false;
    if (root.parent_id) {
      const p = db.prepare('SELECT deleted_at FROM documents WHERE id = ?').get(root.parent_id) as { deleted_at?: number } | undefined;
      parentOrphaned = !p || (p.deleted_at || 0) > 0;
    }
    db.exec('BEGIN');
    try {
      for (const did of ids) restore.run(did);
      if (parentOrphaned) db.prepare('UPDATE documents SET parent_id = ? WHERE id = ?').run('', id);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as unknown as DocRow;
    return { ok: true, restored: ids.length, document: rowToDoc(row) };
  });

  app.delete('/api/trash/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const root = db.prepare('SELECT 1 FROM documents WHERE id = ? AND deleted_at > 0').get(id);
    if (!root) return reply.code(404).send({ error: '回收站中未找到该文档' });
    // Only wipe descendants that are still in the trash; a child restored to the library must survive.
    const ids = [id, ...collectDescendantIds(id).filter((cid) => {
      const r = db.prepare('SELECT deleted_at FROM documents WHERE id = ?').get(cid) as { deleted_at?: number } | undefined;
      return Boolean(r && (r.deleted_at || 0) > 0);
    })];
    const delDoc = db.prepare('DELETE FROM documents WHERE id = ?');
    const delVer = db.prepare('DELETE FROM document_versions WHERE doc_id = ?');
    db.exec('BEGIN');
    try {
      for (const did of ids) { delVer.run(did); delDoc.run(did); }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return { ok: true, deleted: ids.length, deletedIds: ids };
  });

  // ---------- backups ----------
  app.get('/api/backups', { preHandler: requireAuth }, async () => listBackups());
  app.post('/api/backups', { preHandler: requireAuth }, async (request, reply) => {
    try {
      const name = createBackup();
      return reply.code(201).send({ name });
    } catch (e: any) {
      request.log.error(e);
      return reply.code(500).send({ error: '备份失败：' + (e?.message || 'unknown') });
    }
  });
  app.get('/api/backups/:name', { preHandler: requireAuth }, async (request, reply) => {
    const { name } = request.params as { name: string };
    if (!/^craftweb-\d{8}-\d{6}(-\d+)?\.db$/.test(name)) return reply.code(400).send({ error: '无效的备份文件名' });
    const fp = path.join(BACKUP_DIR, name);
    if (!fs.existsSync(fp)) return reply.code(404).send({ error: '备份不存在' });
    reply.header('Content-Type', 'application/octet-stream');
    reply.header('Content-Disposition', `attachment; filename="${name}"`);
    return reply.send(fs.createReadStream(fp));
  });

  app.post('/api/backups/restore-upload', { preHandler: requireAuth }, async (request, reply) => {
    let tmp = '';
    try {
      const data = await request.file();
      if (!data) return reply.code(400).send({ error: '没有文件' });
      tmp = path.join(BACKUP_DIR, `.restore-${randomUUID()}.db`);
      await pipeline(data.file, fs.createWriteStream(tmp));
      try {
        const result = restoreFromBackup(tmp);
        request.log.info({ result }, '[backup] restored from uploaded file');
        return { ...result };
      } catch (e: any) {
        request.log.warn(e);
        return reply.code(400).send({ error: '恢复失败：' + (e?.message || '备份文件无效') });
      }
    } catch (e: any) {
      request.log.error(e);
      return reply.code(400).send({ error: '恢复失败：' + (e?.message || '上传失败') });
    } finally {
      if (tmp) { try { fs.rmSync(tmp); } catch { /* ignore */ } }
    }
  });
  app.post('/api/backups/:name/restore', { preHandler: requireAuth }, async (request, reply) => {
    const { name } = request.params as { name: string };
    if (!/^craftweb-\d{8}-\d{6}(-\d+)?\.db$/.test(name)) return reply.code(400).send({ error: '无效的备份文件名' });
    const fp = path.join(BACKUP_DIR, name);
    if (!fs.existsSync(fp)) return reply.code(404).send({ error: '备份不存在' });
    try {
      const result = restoreFromBackup(fp);
      return { restored: name, ...result };
    } catch (e: any) {
      request.log.warn(e);
      return reply.code(400).send({ error: '恢复失败：' + (e?.message || '备份文件无效') });
    }
  });

  app.get('/api/documents/:id/export/html', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare('SELECT * FROM documents WHERE id = ? AND deleted_at = 0').get(id) as unknown as DocRow | undefined;
    if (!row) return reply.code(404).send({ error: 'not found' });
    let blocks: any[] = [];
    try { const parsed = JSON.parse(row.blocks || '[]'); if (Array.isArray(parsed)) blocks = parsed; } catch { /* ignore */ }
    let pageStyle: Record<string, string> = {};
    try { pageStyle = JSON.parse(row.page_style || '{}'); } catch { /* ignore */ }
    const html = renderDocumentHtml({ title: row.title || '未命名文档', icon: row.icon, pageStyle, blocks }, {
      resolveImage: (url: string) => {
        const matched = /^\/uploads\/([A-Za-z0-9._-]+)(?:\?.*)?$/.exec(url);
        if (!matched) return url;
        try {
          const file = matched[1];
          const ext = path.extname(file).toLowerCase();
          return 'data:' + (MIME[ext] || 'application/octet-stream') + ';base64,' + fs.readFileSync(path.join(UPLOADS_DIR, file)).toString('base64');
        } catch { return url; }
      },
    });
    const name = (row.title || '未命名文档').replace(/[\\/:*?"<>|]/g, '_').trim() || 'document';
    reply.header('Content-Type', 'text/html; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="document.html"; filename*=UTF-8''${encodeURIComponent(name + '.html')}`);
    return reply.send(html);
  });
  app.get('/api/documents/:id/versions', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = db.prepare('SELECT 1 FROM documents WHERE id = ? AND deleted_at = 0').get(id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    return listVersions(id);
  });

  app.post('/api/documents/:id/versions', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const vid = saveVersion(id, 'manual', true);
    if (vid === null) return reply.code(404).send({ error: 'not found' });
    return reply.code(201).send({ ok: true, id: vid });
  });

  app.get('/api/documents/:id/versions/:versionId', { preHandler: requireAuth }, async (request, reply) => {
    const { id, versionId } = request.params as { id: string; versionId: string };
    const row = db.prepare('SELECT * FROM document_versions WHERE id = ? AND doc_id = ?').get(Number(versionId), id) as { id: number; doc_id: string; title: string; blocks: string; reason: string; created_at: number } | undefined;
    if (!row) return reply.code(404).send({ error: '版本不存在' });
    let blocks: any[] = [];
    try { const parsed = JSON.parse(row.blocks || '[]'); blocks = Array.isArray(parsed) ? parsed : []; } catch { /* empty */ }
    return { id: row.id, docId: row.doc_id, title: row.title, blocks, reason: row.reason, createdAt: row.created_at };
  });

  app.post('/api/documents/:id/versions/:versionId/restore', { preHandler: requireAuth }, async (request, reply) => {
    const { id, versionId } = request.params as { id: string; versionId: string };
    const row = db.prepare('SELECT id FROM documents WHERE id = ? AND deleted_at = 0').get(id);
    if (!row) return reply.code(404).send({ error: 'not found' });
    const ver = db.prepare('SELECT title, blocks FROM document_versions WHERE id = ? AND doc_id = ?').get(Number(versionId), id) as { title: string; blocks: string } | undefined;
    if (!ver) return reply.code(404).send({ error: '版本不存在' });
    saveVersion(id, 'before-restore', true);
    let blocks: any[] = [];
    try { const parsed = JSON.parse(ver.blocks || '[]'); blocks = Array.isArray(parsed) ? parsed : []; } catch { blocks = []; }
    const now = Date.now();
    db.prepare('UPDATE documents SET title = ?, blocks = ?, search_text = ?, updated_at = ? WHERE id = ?')
      .run(ver.title || '未命名文档', JSON.stringify(blocks), blocksText(blocks).slice(0, 200000), now, id);
    linkChildDocs(blocks, id);
    const updated = db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as unknown as DocRow;
    return { ok: true, document: rowToDoc(updated) };
  });

  app.post('/api/documents/:id/duplicate', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const rows = db.prepare('SELECT * FROM documents WHERE deleted_at = 0').all() as unknown as DocRow[];
    const root = rows.find((r) => r.id === id);
    if (!root) return reply.code(404).send({ error: 'not found' });
    const childrenByParent = new Map<string, DocRow[]>();
    for (const r of rows) {
      const p = r.parent_id || '';
      if (!p) continue;
      const list = childrenByParent.get(p);
      if (list) list.push(r); else childrenByParent.set(p, [r]);
    }
    const subtree: DocRow[] = [root];
    const seen = new Set<string>([root.id]);
    for (let i = 0; i < subtree.length; i++) {
      for (const child of childrenByParent.get(subtree[i].id) || []) {
        if (seen.has(child.id)) continue;
        seen.add(child.id); subtree.push(child);
      }
    }
    const idMap = new Map<string, string>();
    for (const r of subtree) idMap.set(r.id, randomUUID());
    let copiedRoot: Doc | null = null;
    db.exec('BEGIN');
    try {
      for (const r of subtree) {
        const old = rowToDoc(r);
        const blocks = rewriteDocRefs(old.blocks, idMap);
        const isRoot = r.id === root.id;
        const title = isRoot ? (old.title || '未命名文档') + ' 副本' : old.title;
        const parentId = isRoot ? '' : (idMap.get(r.parent_id) || '');
        const created = insertDoc(title, blocks, old.icon, {
          id: idMap.get(r.id), parentId, spaceId: old.spaceId, folderId: old.folderId,
          cover: old.cover, tags: old.tags, isStarred: old.isStarred, pageStyle: old.pageStyle, tableStyles: old.tableStyles,
        });
        if (isRoot) copiedRoot = created;
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    return reply.code(201).send(copiedRoot);
  });

  // Search across all documents: every term must match (title or content);
  // results are ranked by relevance (title hits weigh more than body hits).
  app.get('/api/search', { preHandler: requireAuth }, async (request) => {
    const raw = String((request.query as any).q || '').trim();
    if (!raw) return [];
    const terms = Array.from(new Set(raw.toLowerCase().split(/\s+/).filter(Boolean))).slice(0, 6);
    if (!terms.length) return [];
    const rows = db.prepare('SELECT * FROM documents WHERE deleted_at = 0').all() as unknown as DocRow[];
    const scored: { r: DocRow; score: number; text: string }[] = [];
    for (const r of rows) {
      const title = (r.title || '').toLowerCase();
      const text = (r.search_text || '').toLowerCase();
      let score = 0;
      let matchedAll = true;
      for (const term of terms) {
        const inTitle = title === term ? 60 : title.startsWith(term) ? 35 : title.includes(term) ? 20 : 0;
        let count = 0;
        let from = 0;
        while (count < 12) { const i = text.indexOf(term, from); if (i < 0) break; count++; from = i + term.length; }
        const inText = count ? 12 + count * 3 : 0;
        if (!inTitle && !inText) { matchedAll = false; break; }
        score += inTitle + inText;
      }
      if (!matchedAll) continue;
      if (title === raw.toLowerCase()) score += 60;
      scored.push({ r, score, text });
    }
    scored.sort((a, b) => b.score - a.score || (b.r.updated_at || 0) - (a.r.updated_at || 0));
    return scored.slice(0, 50).map(({ r, text }) => {
      const meta = toMeta(r);
      let idx = -1;
      for (const term of terms) { const i = text.indexOf(term); if (i >= 0 && (idx < 0 || i < idx)) idx = i; }
      let snippet = meta.preview;
      if (idx >= 0) {
        const body = r.search_text || '';
        const start = Math.max(0, idx - 30);
        snippet = (start > 0 ? '…' : '') + body.slice(start, start + 110).replace(/\s+/g, ' ') + (start + 110 < body.length ? '…' : '');
      }
      return { ...meta, snippet };
    });
  });

  app.get('/api/link-preview', { preHandler: requireAuth }, async (request, reply) => {
    const raw = String((request.query as any).url || '').trim();
    if (!raw) return reply.code(400).send({ error: '缺少 url' });
    try { return await fetchLinkPreview(raw); } catch (e: any) { return reply.code(400).send({ error: e?.message || '抓取失败' }); }
  });

  app.get('/api/documents/:id/backlinks', { preHandler: requireAuth }, async (request) => {
    const { id } = request.params as { id: string };
    const rows = db.prepare('SELECT * FROM documents WHERE id != ? AND deleted_at = 0').all(id) as unknown as DocRow[];
    const out: any[] = [];
    for (const row of rows) {
      let found = false;
      try {
        const blocks = JSON.parse(row.blocks || '[]');
        const hasMention = (c: any): boolean => {
          if (!c) return false;
          if (Array.isArray(c)) return c.some(hasMention);
          if (typeof c !== 'object') return false;
          if (c.type === 'link' && typeof c.href === 'string' && (c.href === 'craftweb://doc/' + id || c.href === 'https://craft.local/doc/' + id)) return true;
          if (c.content && hasMention(c.content)) return true;
          return false;
        };
        const walk = (arr: any[]) => {
          for (const b of arr || []) {
            if (found) return;
            if (b?.type === 'pageLink' && b?.props?.docId === id) { found = true; return; }
            if (hasMention(b?.content)) { found = true; return; }
            if (Array.isArray(b?.children)) walk(b.children);
          }
        };
        walk(blocks);
      } catch { /* ignore */ }
      if (found) out.push(toMeta(row));
    }
    return out;
  });

  // ---------- templates ----------
  app.get('/api/templates', { preHandler: requireAuth }, async () => {
    return [...templateIndex.values()].map((v) => v.info).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  });
  app.post('/api/templates/use', { preHandler: requireAuth }, async (request, reply) => {
    const body = (request.body || {}) as any;
    const entry = templateIndex.get(String(body.id || ''));
    if (!entry) return reply.code(404).send({ error: '模板不存在' });
    try {
      const parsed = JSON.parse(fs.readFileSync(entry.file, 'utf8'));
      const converted = craftToDocument(parsed);
      try {
        const n = await localizeBlockAssets(converted.blocks, UPLOADS_DIR, (m) => request.log.warn(m));
        if (n) request.log.info(`localized ${n} assets for template ${entry.info.id}`);
      } catch (e) { request.log.warn(e); }
      const spaceId = typeof body.spaceId === 'string' && spaceExists(body.spaceId) ? body.spaceId : DEFAULT_SPACE_ID;
      const folderId = typeof body.folderId === 'string' && folderExists(body.folderId) ? body.folderId : '';
      const rawCover = extractRootCover(parsed);
      let cover = '';
      if (rawCover) { cover = (await localizeUrl(rawCover, UPLOADS_DIR, (m) => request.log.warn(m))) || (/^https:\/\//.test(rawCover) ? rawCover : ''); }
      const pageStyle = applyTemplateTheme(sanitizePageStyle(parseMaybeObj(parsed.pageStyleProps)));
      const doc = insertDoc(converted.title, converted.blocks, '', { spaceId, folderId, cover, pageStyle });
      return reply.code(201).send(doc);
    } catch (e: any) {
      request.log.error(e);
      return reply.code(400).send({ error: '模板使用失败：' + (e?.message || 'unknown') });
    }
  });

  app.post('/api/import/craft', { preHandler: requireAuth }, async (request, reply) => {
    const body = (request.body || {}) as any;
    const source = body.document ?? body.template ?? body;
    if (!source || typeof source !== 'object' || (!Array.isArray(source.subBlocks) && !Array.isArray(source.blocks))) {
      return reply.code(400).send({ error: '不是有效的 Craft 文档 JSON（需要包含 subBlocks 块树）' });
    }
    try {
      const converted = craftToDocument(source);
      try {
        const n = await localizeBlockAssets(converted.blocks, UPLOADS_DIR, (m) => request.log.warn(m));
        if (n) request.log.info(`localized ${n} assets during Craft import`);
      } catch (e) { request.log.warn(e); }
      const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : converted.title;
      const spaceId = typeof body.spaceId === 'string' && spaceExists(body.spaceId) ? body.spaceId : DEFAULT_SPACE_ID;
      const folderId = typeof body.folderId === 'string' && folderExists(body.folderId) ? body.folderId : '';
      const rawCover = extractRootCover(source);
      let cover = '';
      if (rawCover) { cover = (await localizeUrl(rawCover, UPLOADS_DIR, (m) => request.log.warn(m))) || (/^https:\/\//.test(rawCover) ? rawCover : ''); }
      const pageStyle = applyTemplateTheme(sanitizePageStyle(parseMaybeObj(source.pageStyleProps)));
      // Craft pageCard blocks: tone follows the preceding section heading; cards become linked sub-documents.
      let cardTone = 'gray';
      for (const b of converted.blocks as any[]) {
        if (b?.type === 'heading' && Number(b.props?.level) === 3) {
          const t = cwBlockInlineText(b);
          cardTone = t.includes('Adding') ? 'gray' : t.includes('Styling') ? 'green' : t.includes('Organizing') ? 'pink' : t.includes('Sharing') ? 'amber' : 'blue';
        } else if (b?.type === 'pageLink') {
          // The first two Getting Started cards are white in Craft; the third (monochrome icon) is light gray.
          const cardTitle = String(b.props?.title || '').trim();
          const whiteCards = ['Adding Text', 'Adding Images, Videos and Files'];
          b.props = { ...(b.props || {}), tone: whiteCards.includes(cardTitle) ? 'white' : cardTone };
        }
      }
      await materializePageCards(converted.blocks as any[], spaceId, folderId);
      const doc = insertDoc(title, converted.blocks, '', { spaceId, folderId, cover, pageStyle });
      linkChildDocs(converted.blocks as any[], doc.id);
      return reply.code(201).send(doc);
    } catch (e: any) {
      request.log.error(e);
      return reply.code(400).send({ error: '导入失败：' + (e?.message || 'unknown') });
    }
  });

  // ---------- uploads ----------
  app.post('/api/uploads', { preHandler: requireAuth }, async (request, reply) => {
    try {
      const data = await request.file();
      if (!data) return reply.code(400).send({ error: '没有文件' });
      const orig = data.filename || 'file';
      let ext = path.extname(orig).toLowerCase().replace(/[^.a-z0-9]/g, '');
      if (!ext) ext = ({ 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'video/mp4': '.mp4', 'application/pdf': '.pdf' } as Record<string, string>)[data.mimetype] || '';
      const name = `${randomUUID()}${ext.slice(0, 12)}`;
      await pipeline(data.file, fs.createWriteStream(path.join(UPLOADS_DIR, name)));
      return { url: `/uploads/${name}` };
    } catch (e: any) {
      request.log.error(e);
      return reply.code(400).send({ error: '上传失败：' + (e?.message || 'unknown') });
    }
  });

  app.get('/uploads/:name', async (request, reply) => {
    const { name } = request.params as { name: string };
    if (!/^[a-zA-Z0-9._-]+$/.test(name)) return reply.code(400).send({ error: 'bad name' });
    const fp = path.join(UPLOADS_DIR, name);
    if (!fs.existsSync(fp)) return reply.code(404).send({ error: 'not found' });
    const ext = path.extname(name).toLowerCase();
    reply.header('Content-Type', MIME[ext] || 'application/octet-stream');
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    return reply.send(fs.createReadStream(fp));
  });

  const indexHtml = path.join(WEB_DIST, 'index.html');
  if (fs.existsSync(indexHtml)) {
    await app.register(fastifyStatic, { root: WEB_DIST, prefix: '/', wildcard: false });
  } else {
    app.log.warn(`web build not found at ${WEB_DIST}; run "pnpm build" first (dev uses Vite on :5173).`);
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.method === 'GET' && !request.url.startsWith('/api/') && !request.url.startsWith('/uploads/') && fs.existsSync(indexHtml)) {
      return reply.type('text/html; charset=utf-8').send(fs.readFileSync(indexHtml));
    }
    return reply.code(404).send({ error: 'not found' });
  });

  await app.listen({ port: PORT, host: HOST });
  app.log.info(`Craft Web server listening on http://${HOST}:${PORT}  (data: ${DATA_DIR}, templates: ${templateIndex.size})`);
}

main().catch((err) => { console.error(err); process.exit(1); });
