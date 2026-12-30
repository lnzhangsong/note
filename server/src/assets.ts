import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const ALLOWED_HOSTS = new Set([
  'res.craft.do', 'resv2.craft.do', 'res.luki.io', 'resv2.luki.io',
  'whiteboardpreview.craftdocs-media.com', 'ml.craftdocs-media.com', 'images.unsplash.com',
]);
const EXT_ALLOW = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'mp4', 'webm', 'mov', 'mp3', 'wav', 'm4a', 'pdf']);
const CT_EXT: Record<string, string> = {
  'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif',
  'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov', 'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'application/pdf': '.pdf',
};

export type Logger = (msg: string) => void;

function allowedUrl(u: string): boolean {
  try { return ALLOWED_HOSTS.has(new URL(u).hostname.toLowerCase()); } catch { return false; }
}

/** Download one remote asset (if from an allowed host) into uploadsDir. Returns /uploads/... or null. */
export async function localizeUrl(u: string, uploadsDir: string, log: Logger = console.warn): Promise<string | null> {
  if (typeof u !== 'string' || !/^https?:\/\//i.test(u) || !allowedUrl(u)) return null;
  try {
    const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const ct = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^(image|video|audio|application\/pdf|application\/octet-stream)/.test(ct)) throw new Error('unexpected content-type ' + ct);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 30 * 1024 * 1024) throw new Error('too large');
    const urlExt = (/\.[A-Za-z0-9]{2,5}$/.exec(new URL(u).pathname)?.[0] || '').slice(1).toLowerCase();
    const ext = EXT_ALLOW.has(urlExt) ? '.' + urlExt : (CT_EXT[ct] || '');
    if (!ext) throw new Error('unsupported type ' + ct);
    const name = randomUUID() + ext;
    fs.writeFileSync(path.join(uploadsDir, name), buf);
    return '/uploads/' + name;
  } catch (e: any) {
    log(`[assets] failed to localize ${u.slice(0, 90)}: ${e?.message || e}`);
    return null;
  }
}

function collectUrls(blocks: any[], out: Set<string>) {
  for (const b of blocks || []) {
    if (!b) continue;
    if (['image', 'video', 'file', 'audio'].includes(b.type)) {
      const u = b?.props?.url;
      if (typeof u === 'string' && allowedUrl(u)) out.add(u);
    }
    if (Array.isArray(b.children)) collectUrls(b.children, out);
  }
}

function rewriteUrls(blocks: any[], map: Map<string, string>) {
  for (const b of blocks || []) {
    if (!b) continue;
    if (b.props && typeof b.props.url === 'string' && map.has(b.props.url)) b.props.url = map.get(b.props.url)!;
    if (Array.isArray(b.children)) rewriteUrls(b.children, map);
  }
}

/** Download remote Craft image/video assets referenced by blocks into uploadsDir and rewrite props.url. */
export async function localizeBlockAssets(blocks: any[], uploadsDir: string, log: Logger = console.warn): Promise<number> {
  const urlSet = new Set<string>();
  collectUrls(blocks, urlSet);
  if (!urlSet.size) return 0;
  const list = [...urlSet].slice(0, 60);
  const map = new Map<string, string>();
  let idx = 0;
  const worker = async () => {
    while (idx < list.length) {
      const u = list[idx++];
      const local = await localizeUrl(u, uploadsDir, log);
      if (local) map.set(u, local);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  rewriteUrls(blocks, map);
  return map.size;
}
