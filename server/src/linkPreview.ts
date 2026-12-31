import dns from 'node:dns/promises';

function isPrivateAddress(addr: string): boolean {
  const ip = addr.toLowerCase();
  if (ip === '::1' || ip === '::') return true;
  if (ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) return true;
  if (ip.startsWith('::ffff:')) return isPrivateAddress(ip.slice(7));
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  if (!m) return true;
  const a = Number(m[1]), b = Number(m[2]);
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, String.fromCharCode(34))
    .replace(/&#0*39;|&apos;/g, String.fromCharCode(39))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)));
}

export function pickAuthor(metas: Record<string, string>): string {
  const raw = metas['author'] || metas['article:author'] || metas['og:article:author'] || metas['twitter:creator'] || '';
  return raw.replace(/^@+/, '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

export async function fetchLinkPreview(rawUrl: string) {
  const u = new URL(rawUrl);
  if (!/^https?:$/.test(u.protocol)) throw new Error('只支持 http/https 链接');
  const host = u.hostname;
  if (host === 'localhost' || host.endsWith('.local')) throw new Error('不允许访问本机/内网地址');
  const addrs = await dns.lookup(host, { all: true, verbatim: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error('不允许访问内网地址');
  const res = await fetch(u.toString(), {
    redirect: 'follow',
    signal: AbortSignal.timeout(9000),
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CraftWeb/1.0)', Accept: 'text/html,application/xhtml+xml' },
  });
  if (!res.ok) throw new Error('抓取失败 HTTP ' + res.status);
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('text/html')) throw new Error('不是 HTML 页面');
  const html = (await res.text()).slice(0, 400000);
  const finalUrl = res.url || u.toString();
  const metas: Record<string, string> = {};
  const tagRe = /<meta\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(html))) {
    const tag = m[0];
    const key = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const val = /content\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (key && val != null) metas[key] = decodeEntities(val);
  }
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = ((metas['og:title'] || (titleMatch && titleMatch[1]) || '').replace(/\s+/g, ' ').trim() || host).slice(0, 200);
  const description = (metas['og:description'] || metas['description'] || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  let image = metas['og:image'] || metas['twitter:image'] || '';
  let favicon = '';
  const iconTag = /<link\b[^>]*rel\s*=\s*["'][^"']*icon[^"']*["'][^>]*>/i.exec(html);
  if (iconTag) { const hm = /href\s*=\s*["']([^"']+)["']/i.exec(iconTag[0]); if (hm) favicon = hm[1]; }
  const abs = (v: string) => { try { return new URL(v, finalUrl).toString(); } catch { return ''; } };
  image = image ? abs(image) : '';
  favicon = favicon ? abs(favicon) : abs('/favicon.ico');
  const siteName = (metas['og:site_name'] || host).slice(0, 80);
  const author = pickAuthor(metas);
  return { url: finalUrl.slice(0, 1000), title, description, image: image.slice(0, 1000), favicon: favicon.slice(0, 1000), siteName, author };
}
