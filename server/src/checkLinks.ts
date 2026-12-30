import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.resolve(__dirname, '..');
const PROJECT_ROOT = path.resolve(SERVER_ROOT, '..');
try { process.loadEnvFile(path.join(PROJECT_ROOT, '.env')); } catch { /* no .env */ }
const DATA_DIR = process.env.DATA_DIR ? path.resolve(PROJECT_ROOT, process.env.DATA_DIR) : path.join(PROJECT_ROOT, 'data');
const dbPath = path.join(DATA_DIR, 'craftweb.db');

type Issue = { level: 'error' | 'warning'; type: string; docId: string; docTitle: string; detail: string };

if (!fs.existsSync(dbPath)) {
  console.error(`[check:links] database not found: ${dbPath}`);
  process.exit(2);
}

const db = new DatabaseSync(dbPath);
const columns = db.prepare('PRAGMA table_info(documents)').all() as { name: string }[];
const hasTrash = columns.some((c) => c.name === 'deleted_at');
const rows = db.prepare(`SELECT id, title, parent_id, blocks FROM documents${hasTrash ? ' WHERE deleted_at = 0' : ''}`).all() as { id: string; title: string; parent_id: string; blocks: string }[];
const byId = new Map(rows.map((r) => [r.id, r]));
const issues: Issue[] = [];

function walkBlocks(blocks: any[], fn: (b: any) => void) {
  for (const b of blocks || []) {
    if (!b || typeof b !== 'object') continue;
    fn(b);
    if (Array.isArray(b.children)) walkBlocks(b.children, fn);
  }
}

for (const row of rows) {
  const title = row.title || '未命名文档';
  const parentId = row.parent_id || '';
  // 1. Orphan: parent_id points to a deleted / missing document.
  if (parentId && !byId.has(parentId)) {
    issues.push({ level: 'error', type: 'orphan-parent', docId: row.id, docTitle: title, detail: `parent_id "${parentId}" does not exist` });
  }
  // 2. Cycle: follow parent_id chain and stop if it loops.
  const seen = new Set<string>([row.id]);
  let cur = parentId;
  while (cur && byId.has(cur)) {
    if (seen.has(cur)) {
      issues.push({ level: 'error', type: 'parent-cycle', docId: row.id, docTitle: title, detail: `parent chain loops at "${cur}"` });
      break;
    }
    seen.add(cur);
    cur = byId.get(cur)!.parent_id || '';
  }
  // 3. pageLink targets that exist / match parent_id.
  let blocks: any[] = [];
  try { blocks = JSON.parse(row.blocks || '[]'); } catch { issues.push({ level: 'error', type: 'bad-blocks-json', docId: row.id, docTitle: title, detail: 'blocks is not valid JSON' }); continue; }
  walkBlocks(Array.isArray(blocks) ? blocks : [], (b) => {
    if (b.type !== 'pageLink') return;
    const target = String(b?.props?.docId || '');
    if (!target) return;
    if (target === row.id) {
      issues.push({ level: 'error', type: 'self-link', docId: row.id, docTitle: title, detail: 'pageLink points to its own document' });
      return;
    }
    const targetRow = byId.get(target);
    if (!targetRow) {
      issues.push({ level: 'error', type: 'missing-link-target', docId: row.id, docTitle: title, detail: `pageLink target "${target}" does not exist` });
    } else if ((targetRow.parent_id || '') !== row.id) {
      issues.push({ level: 'warning', type: 'parent-mismatch', docId: row.id, docTitle: title, detail: `pageLink target "${targetRow.title || target}" has parent "${targetRow.parent_id || ''}"` });
    }
  });
}

const errors = issues.filter((i) => i.level === 'error');
const warnings = issues.filter((i) => i.level === 'warning');
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ database: dbPath, documents: rows.length, errors: errors.length, warnings: warnings.length, issues }, null, 2));
} else {
  console.log(`[check:links] database: ${dbPath}`);
  console.log(`[check:links] scanned ${rows.length} documents: ${errors.length} error(s), ${warnings.length} warning(s)`);
  for (const i of issues) {
    console.log(`  [${i.level}] ${i.type} · ${i.docTitle} (${i.docId}): ${i.detail}`);
  }
  if (!issues.length) console.log('  all page links and parent chains are consistent');
}
db.close();
process.exit(errors.length ? 1 : 0);
