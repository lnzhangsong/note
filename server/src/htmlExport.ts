/** Self-contained HTML export for Craft Web documents. */

type InlineNode = { type?: string; text?: string; styles?: Record<string, any>; href?: string; content?: InlineNode[] };
type Block = { type?: string; props?: Record<string, any>; content?: any; children?: Block[] };

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, (ch) => ESC[ch]);

const TEXT_COLORS: Record<string, string> = { gray: '#6e6e73', brown: '#775225', red: '#a23b2a', orange: '#b25e09', yellow: '#8a6d00', green: '#2e6b3f', blue: '#1f5fa8', purple: '#5b3a9e', pink: '#a83a6e' };
const BG_COLORS: Record<string, string> = { gray: '#efeff0', brown: '#f3e8dc', red: '#fbe3e1', orange: '#fdebd4', yellow: '#fff4c8', green: '#dff3e4', blue: '#ddeaff', purple: '#ece1fb', pink: '#fbe1ec' };

type ExportOptions = { resolveImage?: (url: string) => string };

function safeHref(raw: unknown): string {
  const href = String(raw ?? '').trim();
  if (!href) return '#';
  if (href.startsWith('craftweb://doc/')) return '/doc/' + encodeURIComponent(href.slice('craftweb://doc/'.length));
  if (href.startsWith('https://craft.local/doc/')) return '/doc/' + encodeURIComponent(href.slice('https://craft.local/doc/'.length));
  if (/^(https?:|mailto:|tel:|#|\/)/i.test(href)) return href;
  return '#';
}

export function renderInline(nodes: any): string {
  if (typeof nodes === 'string') return esc(nodes);
  if (!Array.isArray(nodes)) return '';
  let out = '';
  for (const node of nodes as InlineNode[]) {
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'link') { out += `<a href="${esc(safeHref(node.href))}">${renderInline(node.content)}</a>`; continue; }
    if (node.type === 'mathInline') { const latex = String((node as any).props?.latex || ''); out += `<span class="inline-math" data-latex="${esc(latex)}">${esc(latex)}</span>`; continue; }
    if (node.type === 'text' || typeof node.text === 'string') {
      let html = esc(node.text ?? '');
      const styles = node.styles || {};
      if (styles.code) html = `<code>${html}</code>`;
      if (styles.bold) html = `<strong>${html}</strong>`;
      if (styles.italic) html = `<em>${html}</em>`;
      if (styles.underline) html = `<u>${html}</u>`;
      if (styles.strike) html = `<s>${html}</s>`;
      const bg = BG_COLORS[String(styles.backgroundColor || '')];
      const color = TEXT_COLORS[String(styles.textColor || '')];
      if (bg) html = `<mark style="background:${bg}">${html}</mark>`;
      if (color) html = `<span style="color:${color}">${html}</span>`;
      out += html;
    } else if (Array.isArray(node.content)) {
      out += renderInline(node.content);
    }
  }
  return out;
}

function plainText(content: any): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((node: any) => (typeof node === 'string' ? node : (typeof node?.text === 'string' ? node.text : plainText(node?.content)))).join('');
}

function renderTable(block: Block): string {
  const rows = Array.isArray(block.content?.rows) ? block.content.rows : [];
  let html = '<table>';
  for (const row of rows) {
    if (!row || !Array.isArray(row.cells)) continue;
    html += '<tr>';
    for (const cell of row.cells) {
      const colspan = Number(cell?.props?.colspan) || 1;
      const rowspan = Number(cell?.props?.rowspan) || 1;
      const attrs = (colspan > 1 ? ` colspan="${colspan}"` : '') + (rowspan > 1 ? ` rowspan="${rowspan}"` : '');
      html += `<td${attrs}>${renderInline(cell?.content)}</td>`;
    }
    html += '</tr>';
  }
  return html + '</table>';
}

function renderBlock(block: Block, options: ExportOptions): string {
  const type = block.type || 'paragraph';
  const props = block.props || {};
  const inner = renderInline(block.content);
  const children = renderBlocks(block.children || [], options);
  const kids = children ? `<div class="children">${children}</div>` : '';
  switch (type) {
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(props.level) || 1));
      return `<h${level}>${inner || '<br>'}</h${level}>${children}`;
    }
    case 'bulletListItem': return `<ul><li>${inner}${kids}</li></ul>`;
    case 'numberedListItem': return `<ol><li>${inner}${kids}</li></ol>`;
    case 'checkListItem': {
      const checked = Boolean(props.checked);
      return `<ul class="tasks"><li class="task${checked ? ' done' : ''}"><label><input type="checkbox" disabled${checked ? ' checked' : ''}> <span>${inner}</span></label>${kids}</li></ul>`;
    }
    case 'quote': return `<blockquote>${inner}${kids}</blockquote>`;
    case 'callout': return `<div class="callout callout-${esc(props.tone || 'yellow')}"><span class="callout-icon">${esc(props.icon || '💡')}</span><div class="callout-body">${inner}${kids}</div></div>`;
    case 'codeBlock': {
      const language = typeof props.language === 'string' && props.language ? ` class="language-${esc(props.language)}"` : '';
      return `<pre><code${language}>${esc(plainText(block.content))}</code></pre>${children}`;
    }
    case 'image': {
      const caption = String(props.caption || '');
      const raw = String(props.url || '');
      const src = raw && options.resolveImage ? options.resolveImage(raw) : raw;
      if (!src) return kids;
      return `<figure><img src="${esc(src)}" alt="${esc(caption || props.name || '')}">${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}</figure>${children}`;
    }
    case 'divider': return `<hr>${children}`;
    case 'pageBreak': return '<div class="page-break"></div>';
    case 'caption': return `<p class="caption">${inner || '&nbsp;'}</p>${children}`;
    case 'toggleListItem': return `<details><summary>${inner || '&nbsp;'}</summary>${children}</details>`;
    case 'pageLink': {
      const docId = String(props.docId || '');
      const desc = String(props.description || '');
      return `<a class="page-card" href="${esc(docId ? '/doc/' + encodeURIComponent(docId) : '#')}"><span class="page-icon">${esc(props.icon || '📄')}</span><span class="page-text"><strong>${esc(props.title || '未命名文档')}</strong>${desc ? `<span>${esc(desc)}</span>` : ''}</span></a>${children}`;
    }
    case 'bookmark': {
      const desc = String(props.description || '');
      const author = String(props.author || '');
      const img = props.image ? `<img class="bookmark-image" src="${esc(props.image)}" alt="">` : '';
      return `<a class="bookmark" href="${esc(safeHref(props.url))}">${img}<span class="bookmark-text"><strong>${esc(props.title || props.url || '')}</strong>${desc ? `<span>${esc(desc)}</span>` : ''}${author ? `<em class="bookmark-author">${esc(author)}</em>` : ''}<small>${esc(props.siteName || props.url || '')}</small></span></a>${children}`;
    }
    case 'group': return `<section class="group"><div class="group-label" style="margin:8px 0 4px;font-size:12px;color:#666;border-bottom:1px solid #ddd">组合</div>${children}</section>`;
    case 'math': return `<pre class="math">${esc(plainText(block.content))}</pre>${children}`;
    case 'mermaid': return `<pre class="mermaid">${esc(plainText(block.content))}</pre>${children}`;
    case 'table': return `${renderTable(block)}${children}`;
    case 'paragraph':
    default: return `<p>${inner || '<br>'}</p>${children}`;
  }
}

export function renderBlocks(blocks: any, options: ExportOptions = {}): string {
  if (!Array.isArray(blocks)) return '';
  return blocks.map((b) => (b && typeof b === 'object' ? renderBlock(b as Block, options) : '')).join('');
}

function hexLuminance(value?: string): number | null {
  if (!value) return null;
  const hex = String(value).trim().replace('#', '');
  const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  const r = parseInt(full.slice(0, 2), 16), g = parseInt(full.slice(2, 4), 16), b = parseInt(full.slice(4, 6), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function fontStack(font?: string): string {
  if (font && font.includes('mono')) return 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
  if (font && font.includes('serif')) return '"New York", Georgia, "Songti SC", "SimSun", serif';
  if (font && font.includes('rounded')) return '"SF Pro Rounded", ui-rounded, "PingFang SC", "Hiragino Sans GB", sans-serif';
  return '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
}

const DOC_CSS = [
  '  * { box-sizing: border-box; }',
  '  html, body { margin: 0; padding: 0; }',
  '  body { background: #f3f1ed; }',
  '  .doc { max-width: 860px; margin: 32px auto; padding: 56px 64px; border-radius: 16px; line-height: 1.7; font-size: 16px; box-shadow: 0 8px 30px rgba(0,0,0,.08); }',
  '  .doc-header { display: flex; align-items: center; gap: 12px; border-bottom: 1px solid rgba(127,127,127,.28); padding-bottom: 16px; margin-bottom: 24px; }',
  '  .doc-icon { font-size: 34px; line-height: 1; }',
  '  .doc-header h1 { font-size: 28px; margin: 0; flex: 1; letter-spacing: -.3px; }',
  '  h1, h2, h3, h4, h5, h6 { line-height: 1.35; margin: 22px 0 8px; }',
  '  h1 { font-size: 28px; } h2 { font-size: 24px; } h3 { font-size: 20px; } h4 { font-size: 18px; } h5 { font-size: 16px; } h6 { font-size: 15px; }',
  '  p { margin: 9px 0; }',
  '  a { color: #1f6fd0; text-decoration: underline; text-underline-offset: 2px; }',
  '  ul, ol { margin: 8px 0; padding-left: 26px; }',
  '  li { margin: 3px 0; }',
  '  ul.tasks { list-style: none; padding-left: 0; }',
  '  li.task label { display: flex; align-items: flex-start; gap: 8px; }',
  '  li.task input { margin-top: 6px; }',
  '  li.task.done > label span { text-decoration: line-through; opacity: .6; }',
  '  .children { margin-left: 20px; }',
  '  blockquote { margin: 14px 0; padding: 4px 16px; border-left: 3px solid rgba(127,127,127,.4); opacity: .9; }',
  '  pre { background: rgba(127,127,127,.12); padding: 14px 16px; border-radius: 10px; overflow-x: auto; font-size: 13px; line-height: 1.55; }',
  '  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: rgba(127,127,127,.14); padding: 1px 4px; border-radius: 4px; font-size: .9em; }',
  '  pre code { background: transparent; padding: 0; }',
  '  hr { border: none; border-top: 1px solid rgba(127,127,127,.3); margin: 22px 0; }',
  '  figure { margin: 14px 0; }',
  '  figure img { max-width: 100%; border-radius: 10px; display: block; }',
  '  figcaption { font-size: 12.5px; opacity: .65; margin-top: 6px; }',
  '  table { border-collapse: collapse; width: 100%; margin: 14px 0; }',
  '  td { border: 1px solid rgba(127,127,127,.32); padding: 8px 10px; vertical-align: top; }',
  '  .callout { display: flex; gap: 10px; padding: 12px 14px; border-radius: 12px; margin: 12px 0; border: 1px solid #f1e2a8; background: #fff8db; color: #1d1d1f; }',
  '  .callout-blue { background: #eef5ff; border-color: #cfe0ff; }',
  '  .callout-green { background: #eefaf1; border-color: #c6ecd3; }',
  '  .callout-pink { background: #fff0f5; border-color: #f7ccd9; }',
  '  .callout-purple { background: #f6f0ff; border-color: #ddcff7; }',
  '  .callout-gray { background: #f6f5f3; border-color: #e6e3dd; }',
  '  .callout-icon { font-size: 18px; line-height: 1.4; }',
  '  .callout-body { flex: 1; min-width: 0; }',
  '  .page-card { display: flex; gap: 10px; width: 300px; max-width: 100%; margin: 10px 0; padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(127,127,127,.25); background: rgba(127,127,127,.08); color: inherit; text-decoration: none; align-items: center; }',
  '  .page-icon { font-size: 22px; }',
  '  .page-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
  '  .page-text strong { font-size: 14px; } .page-text span { font-size: 12px; opacity: .7; }',
  '  .bookmark { display: flex; gap: 12px; margin: 10px 0; padding: 12px 14px; border-radius: 10px; border: 1px solid rgba(127,127,127,.25); color: inherit; text-decoration: none; align-items: center; background: rgba(127,127,127,.06); }',
  '  .bookmark-image { width: 72px; height: 52px; object-fit: cover; border-radius: 6px; }',
  '  .bookmark-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }',
  '  .bookmark-text span { font-size: 12.5px; opacity: .75; }',
  '  .bookmark-author { font-style: normal; font-size: 11.5px; opacity: .65; }',
  '  .bookmark-text small { font-size: 11px; opacity: .6; }',
  '  mark { color: inherit; }',
  '  details { margin: 8px 0; } summary { cursor: pointer; }',
  '  .caption { font-size: 13px; line-height: 1.6; color: #6e6e73; }',
  '  .page-break { height: 0; margin: 28px 0; border-top: 1px dashed rgba(127,127,127,.4); break-after: page; page-break-after: always; }',
  '  @media (max-width: 640px) { .doc { margin: 12px; padding: 24px 18px; } }',
  '  @media print { body { background: #fff; } .page-break { border: 0; margin: 0; } .doc { box-shadow: none; margin: 0; max-width: none; border-radius: 0; padding: 0; } }',
].join('\n');

export function renderDocumentHtml(document: { title?: string; icon?: string; pageStyle?: Record<string, string>; blocks?: any[] }, options: ExportOptions = {}): string {
  const style = document.pageStyle || {};
  const title = document.title || '未命名文档';
  const icon = document.icon || '';
  const bg = style['doc-color'] || '#ffffff';
  const lum = hexLuminance(bg);
  const dark = lum !== null && lum < 128;
  const rawText = style['text-color'] || '';
  const rawLum = hexLuminance(rawText);
  const textColor = rawText && !(rawLum !== null && ((dark && rawLum < 128) || (!dark && rawLum > 180))) ? rawText : (dark ? '#e8e8e8' : '#1d1d1f');
  const body = renderBlocks(document.blocks || [], options);
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${esc(title)}</title>`,
    '<style>',
    DOC_CSS,
    '</style>',
    '</head>',
    '<body>',
    `<article class="doc" style="background:${esc(bg)};color:${esc(textColor)};font-family:${esc(fontStack(style['font-family']))}">`,
    `<header class="doc-header">${icon ? `<div class="doc-icon">${esc(icon)}</div>` : ''}<h1>${esc(title)}</h1></header>`,
    `<main>${body || '<p><br></p>'}</main>`,
    '</article>',
    '</body>',
    '</html>',
  ].join('\n');
}
