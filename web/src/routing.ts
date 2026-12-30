export const DOC_ROUTE_RE = /^\/doc\/([^/]+)\/?$/;

/** Parse the document id from a pathname such as "/doc/abc" (null for list views). */
export function parseDocRoute(pathname: string): string | null {
  const m = pathname.match(DOC_ROUTE_RE);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return null; }
}

/** Build the canonical in-app document path. */
export const docPath = (id: string) => '/doc/' + encodeURIComponent(id);

/** Extract a document id from an in-app link href (craftweb://, craft.local, or /doc/). */
export function parseDocHref(href: string): string | null {
  if (!href) return null;
  for (const prefix of ['craftweb://doc/', 'https://craft.local/doc/', '/doc/']) {
    if (!href.startsWith(prefix)) continue;
    const rest = href.slice(prefix.length);
    const cut = rest.search(/[?#]/);
    const id = cut >= 0 ? rest.slice(0, cut) : rest;
    if (!id) return null;
    try { return decodeURIComponent(id); } catch { return null; }
  }
  return null;
}
