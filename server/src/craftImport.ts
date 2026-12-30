// Convert Craft's block-tree JSON (templates / exported JSON) into BlockNote partial blocks.
// Based on static analysis of Craft 3.7.4 (see craft-reverse/reports).
import { randomUUID } from 'node:crypto';

type Obj = Record<string, any>;

export type ImportedDoc = { title: string; blocks: Obj[] };

const newId = () => randomUUID().replace(/-/g, '').slice(0, 12);

function parseObj(v: unknown): Obj {
  if (!v) return {};
  if (typeof v === 'string') {
    try { const x = JSON.parse(v); return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; } catch { return {}; }
  }
  return typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {};
}

function clamp(n: number, min: number, max: number) { return Math.max(min, Math.min(max, n)); }

/** Map a Craft hex color pair ("#light #dark") to the nearest BlockNote named color. */
function bnColorFromCraft(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const first = value.split(/[; ]/)[0]?.trim();
  const m = /^#?([0-9a-fA-F]{6})$/.exec(first) || /^#?([0-9a-fA-F]{3})$/.exec(first);
  if (!m) return undefined;
  let hex = m[1];
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 510;
  const sat = max === min ? 0 : (max - min) / (255 - Math.abs(max + min - 255));
  if (l < 0.15) return undefined;
  if (sat < 0.12) return l > 0.8 ? undefined : 'gray';
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  if (h < 15 || h >= 345) return 'red';
  if (h < 45) return l < 0.45 ? 'brown' : 'orange';
  if (h < 70) return 'yellow';
  if (h < 200) return 'green';
  if (h < 255) return 'blue';
  if (h < 310) return 'purple';
  return 'pink';
}

/** Craft block decorations store color as "#textHex #bgHex"; the second hex is the panel tint. */
function bnBlockBgFromCraft(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const parts = value.trim().split(/[; ]+/);
  const bg = parts[1] || parts[0];
  if (!bg) return undefined;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(bg) || /^#?([0-9a-fA-F]{3})$/.exec(bg);
  if (!m) return bnColorFromCraft(bg);
  let hex = m[1];
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 510;
  const sat = max === min ? 0 : d / (255 - Math.abs(max + min - 255));
  let h = 0;
  if (d > 0) { if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60; else if (max === g) h = ((b - r) / d + 2) * 60; else h = ((r - g) / d + 4) * 60; }
  // Soft periwinkle tints (like #aaa9ff) use the lavender panel; vivid sky blues use the blue panel.
  if (sat < 0.68 && h >= 220 && h < 285) return 'purple';
  return bnColorFromCraft(bg);
}

/** Convert Craft text runs (range: [start, length] + isBold/isItalic/.../linkURL) to BlockNote inline content. */
function inlineFromCraft(text: string, runAttrs: unknown): Obj[] {
  if (!text) return [];
  const runs = (Array.isArray(runAttrs) ? runAttrs : [])
    .filter((r: any) => Array.isArray(r?.range) && r.range.length === 2)
    .map((r: any) => ({ ...r, start: clamp(Number(r.range[0]) || 0, 0, text.length), len: clamp(Number(r.range[1]) || 0, 0, text.length) }))
    .filter((r: any) => r.len > 0);
  const cuts = new Set<number>([0, text.length]);
  for (const r of runs) { cuts.add(r.start); cuts.add(Math.min(text.length, r.start + r.len)); }
  const points = [...cuts].sort((a, b) => a - b);
  const out: Obj[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    if (b <= a) continue;
    const seg = text.slice(a, b);
    const styles: Obj = {};
    let href: string | undefined;
    for (const r of runs) {
      if (!(r.start <= a && a < r.start + r.len)) continue;
      if (r.isBold) styles.bold = true;
      if (r.isItalic) styles.italic = true;
      if (r.isStrikethrough) styles.strike = true;
      if (r.isCode) styles.code = true;
      if (r.highlightColor) { const c = bnColorFromCraft(r.highlightColor); if (c) styles.backgroundColor = c; }
      if (r.textColor) { const c = bnColorFromCraft(r.textColor); if (c) styles.textColor = c; }
      if (r.linkURL) href = String(r.linkURL);
    }
    // ProseMirror/BlockNote code marks exclude all other marks; Craft allows e.g. italic+code.
    if ((styles as Obj).code) { for (const k of Object.keys(styles)) if (k !== 'code') delete (styles as Obj)[k]; }
    const prev = out[out.length - 1];
    if (!href && prev && prev.type === 'text' && JSON.stringify(prev.styles) === JSON.stringify(styles)) {
      prev.text += seg;
      continue;
    }
    if (href) {
      out.push({ type: 'link', href, content: [{ type: 'text', text: seg, styles }] });
    } else {
      out.push({ type: 'text', text: seg, styles });
    }
  }
  return out;
}

function paragraphFromText(text: string): Obj {
  return { id: newId(), type: 'paragraph', props: {}, content: text ? [{ type: 'text', text, styles: {} }] : [], children: [] };
}

function propsFromCraftStyle(style: Obj): Obj {
  const props: Obj = {};
  const color = bnColorFromCraft(style.color);
  if (color) props.textColor = color;
  const align = style.alignmentStyle;
  if (align === 'center' || align === 'right' || align === 'justify') props.textAlignment = align;
  return props;
}

function convertText(b: Obj, style: Obj, runs: unknown, props: Obj): Obj {
  const text = String(b.text || '');
  const content = inlineFromCraft(text, runs);
  const listStyle = String(style.listStyle || 'none');
  const textStyle = String(style.textStyle || 'body');
  if (textStyle === 'pageCard') {
    const sub = Array.isArray(b.subBlocks) ? (b.subBlocks as Obj[]) : [];
    let desc = '';
    for (const sb of sub) { const t = String(sb?.text || '').trim(); if (t) { desc = t.slice(0, 140); break; } }
    return { id: newId(), type: 'pageLink', props: { docId: '', title: text.trim() || '未命名页面', description: desc, tone: '' }, children: [] };
  }
  let type = 'paragraph';
  const blockProps: Obj = { ...propsFromCraftStyle(style), ...props };
  if (listStyle === 'bullet') type = 'bulletListItem';
  else if (listStyle === 'numbered') type = 'numberedListItem';
  else if (listStyle === 'todo') {
    type = 'checkListItem';
    const task = parseObj(b.taskData);
    blockProps.checked = Boolean(task.completed ?? task.isCompleted ?? task.checked);
  } else if (listStyle === 'toggle') type = 'toggleListItem';
  else if (textStyle === 'title') { type = 'heading'; blockProps.level = 1; }
  else if (textStyle === 'heading') { type = 'heading'; blockProps.level = 2; }
  else if (textStyle === 'subtitle') { type = 'heading'; blockProps.level = 3; }
  else if (textStyle === 'strong') { type = 'heading'; blockProps.level = 4; }
  const hasBlockDeco = Boolean(style.decorations && (style.decorations as Obj).block);
  if (hasBlockDeco && style.color) {
    const bg = bnBlockBgFromCraft(style.color) || 'gray';
    blockProps.backgroundColor = bg;
    if (bg === 'purple' && blockProps.textColor === 'blue') blockProps.textColor = 'purple';
  } else if (hasBlockDeco && type === 'toggleListItem') {
    blockProps.backgroundColor = 'gray';
  } else if (type === 'toggleListItem' && textStyle === 'strong') {
    blockProps.backgroundColor = 'gray';
  }
  return { id: newId(), type, props: blockProps, content, children: [] };
}

function convertTable(b: Obj, pluginData: Obj): Obj | null {
  const rows: Obj[] = Array.isArray(pluginData.rows) ? pluginData.rows : [];
  const cols: Obj[] = Array.isArray(pluginData.columns) ? pluginData.columns : [];
  const cells: Obj[] = Array.isArray(pluginData.cells) ? pluginData.cells : [];
  if (!rows.length || !cols.length) return null;
  // Child blocks have no id in templates; child.tempId is referenced by cell.blockId.
  const childByTempId = new Map<string, Obj>();
  for (const ch of b.subBlocks || []) if (ch?.tempId) childByTempId.set(String(ch.tempId), ch);
  const cellByRowCol = new Map<string, Obj>();
  for (const c of cells) cellByRowCol.set(`${c.rowId}:${c.columnId}`, c);
  const outRows = rows.map((r) => ({
    cells: cols.map((c) => {
      const cell = cellByRowCol.get(`${r.id}:${c.id}`);
      const child = cell ? childByTempId.get(String(cell.blockId)) : undefined;
      if (!child) return [];
      const st = parseObj(child.styleAttributes);
      return inlineFromCraft(String(child.text || child.content || ''), st._runAttributes);
    }),
  }));
  return {
    id: newId(), type: 'table', props: { textColor: 'default' },
    content: { type: 'tableContent', rows: outRows },
    children: [],
  };
}

function convertBlock(b: Obj): Obj | Obj[] | null {
  if (!b || typeof b !== 'object') return null;
  const type = String(b.type || 'text');
  const style = parseObj(b.styleAttributes);
  const properties = parseObj(b.properties);
  const styleProps: Obj = {};
  const children = convertCraftBlocks(Array.isArray(b.subBlocks) ? b.subBlocks : []);
  const text = String(b.text || b.content || '');

  if (type === 'text') {
    const blk = convertText(b, style, style._runAttributes, styleProps);
    blk.children = children;
    return blk;
  }
  if (type === 'line') {
    return { id: newId(), type: 'divider', props: {}, children: [] };
  }
  if (type === 'url') {
    const sl = parseObj(properties.smartLinkData);
    const url = String(properties.url || sl.url || text || '');
    if (!url) return paragraphFromText('[链接]');
    const dec = sl.decorator;
    let image = '';
    if (dec && typeof dec === 'object') image = String((dec as Obj).url || (dec as Obj).imageUrl || (dec as Obj).source || '');
    if (!image) image = String(sl.image || sl.imageUrl || '');
    const title = String(properties.title || sl.title || url);
    const description = String(properties.description || sl.description || '');
    const favicon = String(properties.iconUrl || sl.icon || '');
    let siteName = String(sl.platform || '');
    if (!siteName) { try { siteName = new URL(url).hostname; } catch { siteName = ''; } }
    return { id: newId(), type: 'bookmark', props: { url, title, description, image, favicon, siteName }, children: [] };
  }
  if (type === 'image') {
    const url = String(properties.rawUrl || properties.previewImageUrl || properties.url || properties.imageUrl || '');
    if (!url) return children.length ? [paragraphFromText(`[图片：${b.text || '未命名'}]`), ...children] : paragraphFromText(`[图片：${b.text || '未命名'}]`);
    return { id: newId(), type: 'image', props: { url, caption: String(b.text || ''), name: String(properties.fileName || b.text || '') }, children };
  }
  if (type === 'video') {
    const url = String(properties.rawUrl || properties.url || properties.videoUrl || '');
    if (!url) return paragraphFromText(`[视频：${b.text || '未命名'}]`);
    return { id: newId(), type: 'video', props: { url, name: String(properties.fileName || b.text || ''), caption: '' }, children };
  }
  if (type === 'code') {
    const code = String(b.content || b.text || '');
    return { id: newId(), type: 'codeBlock', props: { language: String(properties.language || 'text') }, content: code, children };
  }
  if (type === 'table') {
    const tbl = convertTable(b, parseObj(b.pluginData));
    if (tbl) return tbl;
    return [paragraphFromText(`[表格：${b.text || '未命名'}]`), ...children];
  }
  if (type === 'object' || type === 'objectList') {
    const label = String(b.text || b.content || '对象数据库');
    return [paragraphFromText(`📊 [Craft 对象块：${label}（对象/数据库内容未完整导入）]`), ...children];
  }
  // Unknown type: keep text + children so nothing is silently lost.
  const fallback = paragraphFromText(text || `[${type}]`);
  fallback.children = children;
  return fallback;
}

export function convertCraftBlocks(blocks: unknown): Obj[] {
  const list = Array.isArray(blocks) ? blocks : [];
  const out: Obj[] = [];
  // Craft exports many children as flat siblings carrying styleAttributes.indentationLevel
  // (e.g. the content inside a toggle). Nest them into BlockNote's children tree.
  const stack: { level: number; node: Obj }[] = [];
  for (const b of list) {
    const style = parseObj((b as Obj)?.styleAttributes);
    const level = Math.max(0, Math.min(16, Number(style.indentationLevel || 0)));
    const converted = convertBlock(b as Obj);
    const items = Array.isArray(converted) ? converted : converted ? [converted] : [];
    if (!items.length) continue;
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
    const parent = stack.length ? stack[stack.length - 1].node : null;
    for (const it of items) {
      if (parent) {
        if (!Array.isArray(parent.children)) parent.children = [];
        parent.children.push(it);
      } else out.push(it);
    }
    const last = items[items.length - 1];
    if (last) stack.push({ level, node: last });
  }
  return out;
}

export function craftToDocument(root: Obj): ImportedDoc {
  if (!root || typeof root !== 'object') throw new Error('invalid Craft document');
  const title = String(root.text || root.content || '未命名文档').replace(/\s+/g, ' ').trim() || '未命名文档';
  const tree = Array.isArray(root.subBlocks) ? root.subBlocks : (Array.isArray(root.blocks) ? root.blocks : []);
  const blocks = convertCraftBlocks(tree);
  return { title, blocks };
}
