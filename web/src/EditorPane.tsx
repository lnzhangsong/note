import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from 'react';
import type { DefaultReactSuggestionItem } from '@blocknote/react';
import { useCreateBlockNote, SuggestionMenuController, getDefaultReactSlashMenuItems, getPageBreakReactSlashMenuItems } from '@blocknote/react';
import { BlockNoteView } from '@blocknote/mantine';
import { defaultToggledState } from '@blocknote/core';
import { zh } from '@blocknote/core/locales';
import { ArrowDown, ArrowUp, Bookmark, Check, ChevronLeft, ChevronRight, Copy, Download, ExternalLink, FileText, Lightbulb, Link2, Maximize2, MoreHorizontal, Sigma, Table, Trash2, Workflow, X, ZoomIn, ZoomOut } from 'lucide-react';
import { api } from './api';
import { editorSchema, editorExtensions, DocNavContext } from './editor/schema';
import { observeRichLayout } from './editor/richLayout';
import { CODE_LANGS, codeLabel, normalizeCodeLanguage, isSupportedCodeLanguage } from './editor/codeLanguages';
import { CodeBlockOverlay } from './editor/CodeBlockOverlay';
import { TableColumnResizeOverlay } from './editor/TableColumnResizeOverlay';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

type LightboxItem = { blockId: string; src: string; alt: string; caption: string };
type LightboxState = { items: LightboxItem[]; index: number; zoomed: boolean };
const TABLE_CELL_COLORS = [
  { value: 'default', label: '默认', hex: 'linear-gradient(135deg, transparent 43%, #c7c7cc 43%, #c7c7cc 57%, transparent 57%)', dark: 'linear-gradient(135deg, transparent 43%, #63636a 43%, #63636a 57%, transparent 57%)' },
  { value: 'gray', label: '灰色', hex: '#ebeced', dark: '#3a3a3c' },
  { value: 'brown', label: '棕色', hex: '#e9e5e3', dark: '#4b3a2f' },
  { value: 'red', label: '红色', hex: '#fbe4e4', dark: '#5a2a2e' },
  { value: 'orange', label: '橙色', hex: '#f6e9d9', dark: '#5a3a1f' },
  { value: 'yellow', label: '黄色', hex: '#fbf3db', dark: '#564a1d' },
  { value: 'green', label: '绿色', hex: '#ddedea', dark: '#284a3b' },
  { value: 'blue', label: '蓝色', hex: '#ddebf1', dark: '#2a4058' },
  { value: 'purple', label: '紫色', hex: '#eae4f2', dark: '#43325e' },
  { value: 'pink', label: '粉色', hex: '#f4dfeb', dark: '#573047' },
];

export default function EditorPane({ docId, blocks, saveBlocks, onReady, onStatus, onOpenDoc, mentionDocs, skipUnmountSaveRef, tableStyles, onTableStylesChange }: {
  docId: string; blocks: any[]; saveBlocks: (id: string, blocks: any[]) => Promise<void>; onReady: (editor: any) => void; onStatus: (s: SaveState) => void; onOpenDoc: (id: string) => void; mentionDocs: { id: string; title: string; icon: string }[]; skipUnmountSaveRef?: { current: boolean }; tableStyles?: Record<string, { border?: string; stripe?: string; radius?: string }>; onTableStylesChange?: (next: Record<string, { border?: string; stripe?: string; radius?: string }>) => void;
}) {
  const linkClickRef = useRef<(ev: MouseEvent, ed: any) => boolean>(() => true);
  const editor = useCreateBlockNote({
    schema: editorSchema as any,
    extensions: editorExtensions as any,
    initialContent: blocks as any,
    dictionary: zh as any,
    tables: { splitCells: true, cellBackgroundColor: true, headers: true },
    links: {
      // BlockNote's default handler calls window.open for every link; handle it ourselves so
      // external links only open the action menu and internal page links navigate in-app.
      onClick: (ev: MouseEvent, ed: any) => linkClickRef.current(ev, ed),
    },
    uploadFile: async (file: File) => {
      const fd = new FormData(); fd.append('file', file);
      const res = await api<{ url: string }>('/api/uploads', { form: fd });
      return res.url;
    },
  });
  const [linkMenu, setLinkMenu] = useState<{ url: string; text: string; pos: number; x: number; y: number } | null>(null);
  const [linkEditing, setLinkEditing] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [linkCopied, setLinkCopied] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [codeTip, setCodeTip] = useState<{ blockId: string; top: number; left: number; language: string; theme: string; text: string } | null>(null);
  const [codeMenuOpen, setCodeMenuOpen] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [codeLinkCopied, setCodeLinkCopied] = useState(false);
  const [codeFullscreen, setCodeFullscreen] = useState<{ label: string; html: string; text: string } | null>(null);
  const [linkedRect, setLinkedRect] = useState<{ top: number; left: number; width: number; height: number } | null>(null);
  const [cellMenu, setCellMenu] = useState<{ x: number; y: number; blockId: string; rowIndex: number; columnIndex: number; canSplit: boolean } | null>(null);
  const [cellMenuMode, setCellMenuMode] = useState<'root' | 'style' | 'table'>('root');
  const [cellColorAxis, setCellColorAxis] = useState<'cell' | 'row' | 'column'>('cell');
  const [blockMenu, setBlockMenu] = useState<{ x: number; y: number; blockId: string } | null>(null);
  const [blockHover, setBlockHover] = useState<{ blockId: string; x: number; y: number } | null>(null);
  const [blockCopyTip, setBlockCopyTip] = useState<'text' | 'link' | 'block' | null>(null);
  const [blockMenuMode, setBlockMenuMode] = useState<'root' | 'convert' | 'crop'>('root');
  const [blockMenuType, setBlockMenuType] = useState('');
  const [reminderEditor, setReminderEditor] = useState<{ blockId: string; title: string; value: string; hadReminder: boolean } | null>(null);
  const [reminderAlert, setReminderAlert] = useState<string | null>(null);
  const reminderTimersRef = useRef<number[]>([]);
  const codeHideTimer = useRef<number | null>(null);
const hostRef = useRef<HTMLDivElement>(null);
  const dragImageRef = useRef<{ blockId: string; groupEl: Element } | null>(null);
  const [revealed, setRevealed] = useState(false);
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (ev.key === 'Escape') { setLightbox(null); return; }
      if (typing) return;
      if (ev.key === 'ArrowLeft') setLightbox((prev) => (prev && prev.items.length > 1 ? { ...prev, index: (prev.index - 1 + prev.items.length) % prev.items.length, zoomed: false } : prev));
      else if (ev.key === 'ArrowRight') setLightbox((prev) => (prev && prev.items.length > 1 ? { ...prev, index: (prev.index + 1) % prev.items.length, zoomed: false } : prev));
      else if (ev.key === 'z' || ev.key === 'Z') setLightbox((prev) => (prev ? { ...prev, zoomed: !prev.zoomed } : prev));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightbox]);
  useEffect(() => {
    if (!cellMenu) return;
    const onDown = (ev: MouseEvent) => { if (!(ev.target as HTMLElement)?.closest?.('.cw-table-ctx')) setCellMenu(null); };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setCellMenu(null); };
    const onScroll = () => setCellMenu(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); window.removeEventListener('scroll', onScroll, true); };
  }, [cellMenu]);
  useEffect(() => {
    if (!blockMenu) return;
    const onDown = (ev: MouseEvent) => { if (!(ev.target as HTMLElement)?.closest?.('.cw-block-ctx')) setBlockMenu(null); };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setBlockMenu(null); };
    const onScroll = () => setBlockMenu(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); window.removeEventListener('scroll', onScroll, true); };
  }, [blockMenu]);
  useEffect(() => {
    const label = () => {
      document.querySelectorAll<HTMLElement>('.bn-table-handle').forEach((el) => {
        if (el.hasAttribute('aria-label')) return;
        const isColumn = (el.getAttribute('style') || '').includes('rotate');
        const text = isColumn ? '列操作菜单' : '行操作菜单';
        el.setAttribute('aria-label', text);
        el.setAttribute('title', text);
      });
      document.querySelectorAll<HTMLElement>('.bn-extend-button').forEach((el) => {
        if (el.hasAttribute('aria-label')) return;
        el.setAttribute('aria-label', '添加行或列');
        el.setAttribute('title', '添加行或列');
      });
    };
    label();
    let raf = 0;
    const schedule = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; label(); }); };
    const mo = new MutationObserver(schedule);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, []);
  useEffect(() => {
    if (!codeTip) return;
    const onDown = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest?.('.cw-code-toolbar, .cw-code-menu')) return;
      setCodeMenuOpen(false); setCodeTip(null);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      if (codeMenuOpen) setCodeMenuOpen(false); else setCodeTip(null);
    };
    const onScroll = () => { setCodeMenuOpen(false); setCodeTip(null); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); window.removeEventListener('scroll', onScroll, true); };
  }, [codeTip, codeMenuOpen]);
  useEffect(() => () => { if (codeHideTimer.current !== null) window.clearTimeout(codeHideTimer.current); }, []);
  useEffect(() => {
    if (!codeFullscreen) return;
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setCodeFullscreen(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [codeFullscreen]);
  useEffect(() => {
    if (!linkMenu) return;
    const onDown = (ev: MouseEvent) => { if (!(ev.target as HTMLElement)?.closest?.('.cw-link-menu')) setLinkMenu(null); };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setLinkMenu(null); };
    const onScroll = () => setLinkMenu(null);
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); window.removeEventListener('scroll', onScroll, true); };
  }, [linkMenu]);
  useEffect(() => {
    setRevealed(false);
    onReady(editor);
    let raf = 0;
    let tries = 0;
    let lastCount = -1;
    let stable = 0;
    const countBlocks = (arr: any[]): number => (arr || []).reduce((n, b) => n + 1 + countBlocks(b?.children || []), 0);
    const check = () => {
      const host = hostRef.current;
      const expected = countBlocks((editor.document as any[]) || []);
      const count = host ? host.querySelectorAll('.bn-block-content').length : 0;
      if (count >= expected && count === lastCount) stable += 1; else stable = 0;
      lastCount = count;
      if (stable >= 2 || tries >= 90) { setRevealed(true); return; }
      tries += 1;
      raf = requestAnimationFrame(check);
    };
    raf = requestAnimationFrame(check);
    let cancelled = false;
    try { document.fonts?.ready.then(() => { if (!cancelled) raf = requestAnimationFrame(check); }); } catch { /* ignore */ }
    return () => { cancelled = true; cancelAnimationFrame(raf); onReady(null); };
  }, [editor, onReady]);
  useEffect(() => {
    if (!revealed) return;
    let highlighted = false;
    let highlightTimer = 0;
    let timers: number[] = [];
    const jump = () => {
      if (highlighted) return;
      const match = window.location.hash.match(/^#block-(.+)$/);
      if (!match) return;
      const id = decodeURIComponent(match[1]);
      const el = hostRef.current?.querySelector('.bn-block-outer[data-id="' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id) + '"]') as HTMLElement | null;
      if (!el) return;
      highlighted = true;
      el.scrollIntoView({ block: 'center' });
      const rect = el.getBoundingClientRect();
      setLinkedRect({ top: rect.top, left: rect.left, width: rect.width, height: rect.height });
      window.clearTimeout(highlightTimer);
      highlightTimer = window.setTimeout(() => setLinkedRect(null), 1800);
    };
    const start = () => {
      highlighted = false;
      window.clearTimeout(highlightTimer);
      setLinkedRect(null);
      timers.forEach((t) => window.clearTimeout(t));
      timers = [0, 350, 900].map((ms) => window.setTimeout(jump, ms));
    };
    start();
    window.addEventListener('hashchange', start);
    return () => {
      window.removeEventListener('hashchange', start);
      timers.forEach((t) => window.clearTimeout(t));
      window.clearTimeout(highlightTimer);
    };
  }, [revealed]);
  useEffect(() => {
    // Craft's Reading List opens its first toggle only; other toggles stay collapsed by default.
    const first = ((editor.document as any[]) || []).find((b) => b?.type === 'toggleListItem' && (b?.children?.length));
    if (!first) return;
    const openFirst = () => {
      try { defaultToggledState.set(first, true); } catch { /* ignore */ }
      const btn = document.querySelector('.editor-host .bn-toggle-button');
      if (btn && btn.getAttribute('aria-expanded') === 'false') { try { (btn as HTMLElement).click(); } catch { /* ignore */ } }
    };
    openFirst();
    const timers = [150, 400, 800, 1400].map((ms) => window.setTimeout(openFirst, ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [editor]);
  useEffect(() => {
    const rootEl = document.querySelector('.editor-host') as HTMLElement | null;
    if (!rootEl) return;
  const stopRich = observeRichLayout(rootEl, () => (editor.document as any[]) || []);
  return () => { stopRich(); };
  }, [editor]);

  useEffect(() => {
    const clearHover = () => setBlockHover(null);
    window.addEventListener('scroll', clearHover, true);
    return () => window.removeEventListener('scroll', clearHover, true);
  }, []);
  const timer = useRef<number | null>(null);
  const pending = useRef<any[] | null>(null);
  const saveRef = useRef(saveBlocks);
  saveRef.current = saveBlocks;
  const tableStylesRef = useRef(tableStyles || {});
  tableStylesRef.current = tableStyles || {};
  const syncLayoutDom = () => {
    const host = hostRef.current;
    if (!host) return;
    const walk = (blocks: any[]) => {
      for (const b of blocks || []) {
        if (b?.id) {
          const el = host.querySelector(`.bn-block-outer[data-id="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(b.id) : b.id}"]`) as HTMLElement | null;
          if (el) {
            const layout = b?.props?.layout;
            if (layout === 'small' || layout === 'large') el.dataset.cwLayout = layout;
            else delete el.dataset.cwLayout;
            if (b?.type === 'codeBlock') el.dataset.cwCodeTheme = String(b?.props?.theme || 'auto');
            else if (el.dataset.cwCodeTheme) delete el.dataset.cwCodeTheme;
            if (b?.type === 'group') el.dataset.cwGroupCollapsed = b?.props?.collapsed ? '1' : '0';
            else if (el.dataset.cwGroupCollapsed) delete el.dataset.cwGroupCollapsed;
            if (b?.type === 'divider') el.dataset.cwLine = String(b?.props?.cwLine || 'regular');
            else if (el.dataset.cwLine) delete el.dataset.cwLine;
            if (b?.type === 'table') {
              const style = tableStylesRef.current[b.id] || {};
              el.dataset.cwTableBorder = String(style.border || 'grid');
              el.dataset.cwTableStripe = String(style.stripe || 'off');
              el.dataset.cwTableRadius = String(style.radius || 'square');
            } else if (el.dataset.cwTableBorder) {
              delete el.dataset.cwTableBorder; delete el.dataset.cwTableStripe; delete el.dataset.cwTableRadius;
            }
            if (b?.type === 'image') {
              const ratio = String(b?.props?.cwRatio || 'original');
              el.dataset.cwImageRatio = ratio;
              el.dataset.cwImageCrop = String(b?.props?.cwCrop || 'center');
              const wrapper = el.querySelector('.bn-file-block-content-wrapper') as HTMLElement | null;
              if (wrapper) {
                const currentWidth = wrapper.style.width;
                if (ratio !== 'original' && (!currentWidth || currentWidth === 'fit-content')) wrapper.style.width = '100%';
                else if (ratio === 'original' && currentWidth === '100%') {
                  const width = Number(b?.props?.previewWidth);
                  wrapper.style.width = Number.isFinite(width) && width > 0 ? width + 'px' : 'fit-content';
                }
              }
            } else {
              if (el.dataset.cwImageRatio) delete el.dataset.cwImageRatio;
              if (el.dataset.cwImageCrop) delete el.dataset.cwImageCrop;
            }
          }
        }
        if (Array.isArray(b?.children)) walk(b.children);
      }
    };
    walk((editor.document as any[]) || []);
  };
  useEffect(() => {
    const timers = [0, 200, 600].map((ms) => window.setTimeout(syncLayoutDom, ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, tableStyles]);
  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      if (skipUnmountSaveRef?.current) { skipUnmountSaveRef.current = false; return; }
      const b = pending.current;
      if (b) saveRef.current(docId, b).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);
  const handleChange = () => {
    pending.current = editor.document as any;
    window.requestAnimationFrame(syncLayoutDom);
    onStatus('saving');
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      const b = pending.current; pending.current = null; if (!b) return;
      try { await saveRef.current(docId, b); onStatus('saved'); } catch { onStatus('error'); }
    }, 700);
  };
  const navValue = useMemo(() => ({ openDoc: onOpenDoc }), [onOpenDoc]);
  const openLinkTarget = (url: string) => {
    if (!url) return;
    const prefixes = ['craftweb://doc/', 'https://craft.local/doc/'];
    const hit = prefixes.find((p) => url.startsWith(p));
    if (hit) { onOpenDoc(url.slice(hit.length)); return; }
    window.open(url, '_blank', 'noopener,noreferrer');
  };
  const applyLinkEdit = () => {
    if (!linkMenu) return;
    const url = linkDraft.trim(); if (!url) return;
    try { editor.editLink(url, linkMenu.text || url, linkMenu.pos >= 0 ? linkMenu.pos : undefined); } catch { /* ignore */ }
    setLinkMenu(null); setLinkEditing(false);
  };
  const removeLink = () => {
    if (!linkMenu) return;
    try { editor.deleteLink(linkMenu.pos >= 0 ? linkMenu.pos : undefined); } catch { /* ignore */ }
    setLinkMenu(null); setLinkEditing(false);
  };
  const copyLinkUrl = async () => {
    if (!linkMenu) return;
    try { await navigator.clipboard.writeText(linkMenu.url); }
    catch {
      const ta = document.createElement('textarea'); ta.value = linkMenu.url; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove();
    }
    setLinkCopied(true); window.setTimeout(() => setLinkCopied(false), 1200);
  };
  const openLinkFromEvent = (e: MouseEvent, ed: any, href: string, anchor: HTMLAnchorElement) => {
    const prefixes = ['craftweb://doc/', 'https://craft.local/doc/'];
    const docMatch = href.match(/^\/doc\/([^/?#]+)/);
    const hit = prefixes.find((p) => href.startsWith(p));
    if (hit || docMatch) { onOpenDoc(hit ? href.slice(hit.length) : decodeURIComponent(docMatch![1])); return; }
    let pos = -1; let text = (anchor.textContent || '').trim();
    try {
      const coords = ed?.proseMirrorView?.posAtCoords?.({ left: e.clientX, top: e.clientY });
      const info = coords ? ed.getLinkMarkAtPos(coords.pos) : undefined;
      if (info) { pos = coords.pos; text = info.text || text; }
    } catch { /* fall back to anchor-only edit */ }
    const r = anchor.getBoundingClientRect();
    setLinkMenu({ url: href, text, pos, x: Math.min(window.innerWidth - 130, Math.max(130, r.left + r.width / 2)), y: Math.min(window.innerHeight - 64, r.bottom + 10) });
    setLinkEditing(false); setLinkDraft(href); setLinkCopied(false);
  };
  useEffect(() => {
    linkClickRef.current = (ev: MouseEvent, ed: any) => {
      const a = (ev.target as HTMLElement)?.closest?.('a[data-inline-content-type="link"]') as HTMLAnchorElement | null;
      if (!a) return false;
      const href = a.getAttribute('href') || '';
      if (!href) return false;
      ev.preventDefault();
      openLinkFromEvent(ev, ed, href, a);
      return true;
    };
  }, [onOpenDoc, editor]);
  const getMentionItems = async (query: string): Promise<DefaultReactSuggestionItem[]> => {
    const q = (query || '').trim().toLowerCase();
    return (mentionDocs || []).filter((d) => d.id !== docId && (d.title || '').toLowerCase().includes(q)).slice(0, 20).map((d) => ({
      title: (d.icon ? d.icon + ' ' : '') + (d.title || '未命名文档'),
      subtext: '页面引用',
      group: '页面',
      onItemClick: () => {
        editor.insertInlineContent([{ type: 'link', href: 'https://craft.local/doc/' + d.id, content: [{ type: 'text', text: (d.icon ? d.icon + ' ' : '') + (d.title || '未命名文档'), styles: {} }] } as any]);
      },
    }));
  };
  const cancelCodeHide = () => { if (codeHideTimer.current !== null) { window.clearTimeout(codeHideTimer.current); codeHideTimer.current = null; } };
  const insertSlashBlock = (block: any) => {
    try {
      const cursor = (editor as any).getTextCursorPosition?.();
      const ref = cursor?.block;
      if (!ref) { (editor as any).insertBlocks([block]); return; }
      const inserted = (editor as any).insertBlocks([block], ref, 'after');
      const parts = Array.isArray(ref.content) ? ref.content : [];
      const emptyParagraph = ref.type === 'paragraph' && parts.every((part: any) => !String(part?.text || '').trim());
      if (emptyParagraph) { try { (editor as any).removeBlocks([ref]); } catch { /* ignore */ } }
      const target = inserted?.[0] || (editor as any).getTextCursorPosition?.()?.block;
      if (target) { try { (editor as any).setTextCursorPosition(target, 'end'); } catch { /* ignore */ } }
    } catch { /* ignore */ }
  };
  const makeTableBlock = (rows: number, cols: number) => ({
    type: 'table',
    content: { type: 'tableContent', rows: Array.from({ length: rows }, () => ({ cells: Array.from({ length: cols }, () => '') })) },
  });
  const customSlashItems: DefaultReactSuggestionItem[] = [
    { title: '提示块', subtext: '带图标的彩色提示框', aliases: ['callout', '提示', '提示块'], group: '自定义', icon: <Lightbulb size={18} />, onItemClick: () => insertSlashBlock({ type: 'callout', props: { icon: '💡', tone: 'yellow' } }) },
    { title: '公式（TeX）', subtext: '插入块级数学公式', aliases: ['math', 'formula', 'latex', 'tex', '公式'], group: '自定义', icon: <Sigma size={18} />, onItemClick: () => insertSlashBlock({ type: 'math', content: 'E = mc^2' }) },
    { title: 'Mermaid 图表', subtext: '用文本创建流程图或图表', aliases: ['mermaid', 'diagram', 'chart', '流程图', '图表'], group: '自定义', icon: <Workflow size={18} />, onItemClick: () => insertSlashBlock({ type: 'mermaid', content: 'graph TD\n  A[开始] --> B[完成]' }) },
    { title: '说明', subtext: '较小的灰色说明文字', aliases: ['caption', 'note', '说明', 'caption text'], group: '自定义', icon: <FileText size={18} />, onItemClick: () => insertSlashBlock({ type: 'caption' }) },
    { title: '智能链接', subtext: '带标题、描述和封面的链接卡片', aliases: ['bookmark', 'link', '链接', '书签', '智能链接'], group: '自定义', icon: <Bookmark size={18} />, onItemClick: () => insertSlashBlock({ type: 'bookmark', props: { url: '' } }) },
  ];
  const getSlashItems = async (query: string): Promise<DefaultReactSuggestionItem[]> => {
    const q = (query || '').trim();
    const size = q.match(/^([1-9])\s*[x×]\s*([1-9])$/i);
    if (size) {
      const rows = Number(size[1]); const cols = Number(size[2]);
      return [{
        title: `创建 ${rows} × ${cols} 表格`,
        subtext: '按指定行列数插入表格',
        aliases: [q],
        group: '自定义',
        icon: <Table size={18} />,
        onItemClick: () => insertSlashBlock(makeTableBlock(rows, cols)),
      }];
    }
    const all = [
      ...(getDefaultReactSlashMenuItems(editor as any) as DefaultReactSuggestionItem[]),
      ...(getPageBreakReactSlashMenuItems(editor as any) as DefaultReactSuggestionItem[]),
      ...customSlashItems,
    ];
    if (!q) return all;
    const lower = q.toLowerCase();
    return all.filter((item) => [item.title, item.subtext || '', ...(item.aliases || [])].join(' ').toLowerCase().includes(lower));
  };
  const scheduleCodeHide = () => { cancelCodeHide(); codeHideTimer.current = window.setTimeout(() => { setCodeMenuOpen(false); setCodeTip(null); }, 260); };
  const updateBlockHover = (target: HTMLElement) => {
    if (target.closest?.('.cw-block-hover-btn, .cw-block-ctx, .cw-code-toolbar, .cw-code-menu, .cw-code-fs, .cw-lightbox, .cw-reminder-backdrop, .cw-crop-option')) return;
    const outer = target.closest?.('.bn-block-outer') as HTMLElement | null;
    const content = outer?.querySelector(':scope > .bn-block > .bn-block-content') as HTMLElement | null;
    const blockId = outer?.getAttribute('data-id') || '';
    if (!outer || !content || !blockId || content.getAttribute('data-content-type') === 'codeBlock') { setBlockHover(null); return; }
    const rect = outer.getBoundingClientRect();
    const x = Math.min(window.innerWidth - 36, Math.max(8, rect.right + 6));
    const y = Math.round(rect.top + 2);
    setBlockHover((prev) => (prev && prev.blockId === blockId && Math.abs(prev.x - x) < 1 && Math.abs(prev.y - y) < 1 ? prev : { blockId, x, y }));
  };
  const onEditorMouseLeave = () => { scheduleCodeHide(); setBlockHover(null); };
  const onEditorMouseMove = (e: ReactMouseEvent<HTMLDivElement>) => {
    updateBlockHover(e.target as HTMLElement);
    const content = (e.target as HTMLElement).closest?.('.bn-block-content[data-content-type="codeBlock"]') as HTMLElement | null;
    if (!content) return;
    const outer = content.closest('.bn-block-outer') as HTMLElement | null;
    const blockId = outer?.getAttribute('data-id') || '';
    if (!blockId) return;
    const rect = content.getBoundingClientRect();
    const top = rect.top + 8;
    const left = rect.right - 34;
    let language = 'text'; let theme = 'auto'; let text = '';
    try {
      const block = (editor as any).getBlock?.(blockId);
      const rawLanguage = String(block?.props?.language || 'text');
      language = isSupportedCodeLanguage(rawLanguage) ? normalizeCodeLanguage(rawLanguage) : rawLanguage;
      theme = String(block?.props?.theme || 'auto');
      text = (block?.content || []).map((part: any) => part?.text || '').join('');
    } catch { /* ignore */ }
    if (!text) text = content.querySelector('code')?.textContent || '';
    cancelCodeHide();
    setCodeTip((prev) => (prev && prev.blockId === blockId && Math.abs(prev.top - top) < 2 && Math.abs(prev.left - left) < 2 && prev.language === language && prev.theme === theme) ? prev : { blockId, top, left, language, theme, text });
  };
  const copyCode = async () => {
    if (!codeTip) return;
    const text = codeTip.text || '';
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* fallback */ }
    if (!ok) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text; textarea.style.position = 'fixed'; textarea.style.opacity = '0';
        document.body.appendChild(textarea); textarea.select();
        ok = document.execCommand('copy'); textarea.remove();
      } catch { /* ignore */ }
    }
    if (ok) { setCodeCopied(true); window.setTimeout(() => setCodeCopied(false), 1200); }
  };
  const changeCodeLanguage = (language: string) => {
    if (!codeTip) return;
    const value = isSupportedCodeLanguage(language) ? normalizeCodeLanguage(language) : language;
    try {
      const block = (editor as any).getBlock?.(codeTip.blockId);
      if (block) (editor as any).updateBlock(block, { props: { ...block.props, language: value } });
      setCodeTip((prev) => (prev ? { ...prev, language: value } : prev));
    } catch { /* ignore */ }
  };
  const changeCodeTheme = (themeValue: string) => {
    if (!codeTip) return;
    try {
      const block = (editor as any).getBlock?.(codeTip.blockId);
      if (block) (editor as any).updateBlock(block, { props: { ...block.props, theme: themeValue } });
      setCodeTip((prev) => (prev ? { ...prev, theme: themeValue } : prev));
      const selector = '.bn-block-outer[data-id="' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(codeTip.blockId) : codeTip.blockId) + '"]';
      const outer = hostRef.current?.querySelector(selector) as HTMLElement | null;
      if (outer) outer.dataset.cwCodeTheme = themeValue;
    } catch { /* ignore */ }
  };
  const copyPlainText = async (text: string) => {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* fallback */ }
    if (!ok) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text; textarea.style.position = 'fixed'; textarea.style.opacity = '0';
        document.body.appendChild(textarea); textarea.select();
        ok = document.execCommand('copy'); textarea.remove();
      } catch { /* ignore */ }
    }
    return ok;
  };
  const insertCodeSibling = (placement: 'before' | 'after') => {
    if (!codeTip) return;
    try {
      const block = (editor as any).getBlock?.(codeTip.blockId);
      if (block) (editor as any).insertBlocks([{ type: 'paragraph' }], block, placement, { updateSelection: true });
    } catch { /* ignore */ }
    setCodeMenuOpen(false); setCodeTip(null);
  };
  const deleteCodeBlock = () => {
    if (!codeTip) return;
    try {
      const block = (editor as any).getBlock?.(codeTip.blockId);
      if (block) (editor as any).removeBlocks([block]);
    } catch { /* ignore */ }
    setCodeMenuOpen(false); setCodeTip(null);
  };
  const copyCodeBlockLink = async () => {
    if (!codeTip) return;
    const url = window.location.origin + '/doc/' + encodeURIComponent(docId) + '#block-' + encodeURIComponent(codeTip.blockId);
    if (await copyPlainText(url)) { setCodeLinkCopied(true); window.setTimeout(() => setCodeLinkCopied(false), 1200); }
  };
  const openCodeFullscreen = () => {
    if (!codeTip) return;
    try {
      const outer = hostRef.current?.querySelector('.bn-block-outer[data-id="' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(codeTip.blockId) : codeTip.blockId) + '"]');
      const pre = outer?.querySelector('.bn-block-content[data-content-type="codeBlock"] pre');
      if (!pre) return;
      setCodeFullscreen({ label: codeLabel(codeTip.language), html: pre.innerHTML, text: pre.textContent || '' });
      setCodeMenuOpen(false);
    } catch { /* ignore */ }
  };
  const reminderInputValue = (iso: string): string => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };
  const clearReminderTimers = () => { reminderTimersRef.current.forEach((id) => window.clearTimeout(id)); reminderTimersRef.current = []; };
  const reminderTitleFor = (block: any): string => {
    const text = ((block?.content || []) as any[]).map((part) => part?.text || '').join('').trim().replace(/\s+/g, ' ');
    return codeLabel(String(block?.props?.language || 'text')) + (text ? '：' + text.slice(0, 60) : '');
  };
  const scheduleReminders = () => {
    clearReminderTimers();
    const now = Date.now();
    const walk = (blocks: any[]) => {
      for (const b of blocks || []) {
        if (b?.type === 'codeBlock' && b?.props?.reminder) {
          const due = new Date(String(b.props.reminder)).getTime();
          if (Number.isFinite(due) && due > now) {
            const delay = due - now;
            if (delay > 2147483000) {
              reminderTimersRef.current.push(window.setTimeout(scheduleReminders, 2147483000));
            } else {
              const id = window.setTimeout(() => {
                setReminderAlert('提醒：' + reminderTitleFor(b));
                try {
                  const latest = (editor as any).getBlock?.(b.id);
                  if (latest && String(latest.props?.reminder || '') === String(b.props.reminder)) (editor as any).updateBlock(latest, { props: { ...latest.props, reminder: '' } });
                } catch { /* ignore */ }
                scheduleReminders();
              }, delay);
              reminderTimersRef.current.push(id);
            }
          }
        }
        if (Array.isArray(b?.children)) walk(b.children);
      }
    };
    walk(((editor as any).document || []) as any[]);
  };
  const openReminderEditor = () => {
    if (!codeTip) return;
    try {
      const block = (editor as any).getBlock?.(codeTip.blockId);
      const iso = String(block?.props?.reminder || '');
      setReminderEditor({ blockId: codeTip.blockId, title: codeLabel(codeTip.language), value: reminderInputValue(iso), hadReminder: !!iso });
      setCodeMenuOpen(false);
    } catch { /* ignore */ }
  };
  const saveReminder = (value: string) => {
    if (!reminderEditor) return;
    try {
      const block = (editor as any).getBlock?.(reminderEditor.blockId);
      if (block) {
        let iso = '';
        if (value) { const d = new Date(value); if (!Number.isNaN(d.getTime())) iso = d.toISOString(); }
        (editor as any).updateBlock(block, { props: { ...block.props, reminder: iso } });
      }
    } catch { /* ignore */ }
    setReminderEditor(null);
    window.setTimeout(scheduleReminders, 0);
  };
  useEffect(() => {
    scheduleReminders();
    const timer = window.setTimeout(scheduleReminders, 500);
    return () => { window.clearTimeout(timer); clearReminderTimers(); };
  }, [editor]);
  const updateImageField = (field: 'caption' | 'name', value: string) => {
    if (!lightbox) return;
    const current = lightbox.items[lightbox.index];
    if (!current) return;
    setLightbox((prev) => {
      if (!prev) return prev;
      return { ...prev, items: prev.items.map((item, i) => (i === prev.index ? { ...item, ...(field === 'caption' ? { caption: value } : { alt: value }) } : item)) };
    });
    try {
      const block = (editor as any).getBlock?.(current.blockId);
      if (block) (editor as any).updateBlock(block, { props: { ...block.props, [field]: value } });
    } catch { /* ignore */ }
  };
  const stepLightbox = (delta: number) => {
    setLightbox((prev) => {
      if (!prev || prev.items.length < 2) return prev;
      return { ...prev, index: (prev.index + delta + prev.items.length) % prev.items.length, zoomed: false };
    });
  };
  const toggleLightboxZoom = () => setLightbox((prev) => (prev ? { ...prev, zoomed: !prev.zoomed } : prev));
  const currentImage = lightbox?.items[lightbox.index] || null;
  const runTableCellCommand = (command: 'row-before' | 'row-after' | 'row-delete' | 'col-before' | 'col-after' | 'col-delete' | 'split') => {
    if (!cellMenu) return;
    try {
      const ext = (editor as any).getExtension?.('table-behavior');
      if (ext) {
        const { blockId, rowIndex, columnIndex } = cellMenu;
        if (command === 'row-before') ext.insertRow?.({ id: blockId, rowIndex, side: 'before' });
        else if (command === 'row-after') ext.insertRow?.({ id: blockId, rowIndex, side: 'after' });
        else if (command === 'row-delete') ext.deleteRow?.({ id: blockId, rowIndex });
        else if (command === 'col-before') ext.insertColumn?.({ id: blockId, columnIndex, side: 'before' });
        else if (command === 'col-after') ext.insertColumn?.({ id: blockId, columnIndex, side: 'after' });
        else if (command === 'col-delete') ext.deleteColumn?.({ id: blockId, columnIndex });
        else if (command === 'split') ext.splitCell?.({ id: blockId, targetCell: { row: rowIndex, col: columnIndex } });
      }
    } catch { /* ignore */ }
    setCellMenu(null);
  };
  const runTableCellColor = (color: string) => {
    if (!cellMenu) return;
    try {
      const ext = (editor as any).getExtension?.('table-behavior');
      ext?.setHandleColor?.({ id: cellMenu.blockId, targetCell: { row: cellMenu.rowIndex, col: cellMenu.columnIndex }, axis: cellColorAxis, attribute: 'backgroundColor', color });
    } catch { /* ignore */ }
    setCellMenu((prev) => (prev ? { ...prev } : prev));
  };
  const toggleTableCellHeader = (axis: 'row' | 'column') => {
    if (!cellMenu) return;
    try {
      const ext = (editor as any).getExtension?.('table-behavior');
      const target = { id: cellMenu.blockId, targetCell: { row: cellMenu.rowIndex, col: cellMenu.columnIndex }, axis };
      const enabled = !Boolean(ext?.getHeaderAtHandle?.(target));
      ext?.setHeaderAtHandle?.({ ...target, enabled });
    } catch { /* ignore */ }
    setCellMenu((prev) => (prev ? { ...prev } : prev));
  };
  const activeTableStyle = (() => {
    const style = cellMenu ? (tableStyles || {})[cellMenu.blockId] || {} : {};
    return { border: String(style.border || 'grid'), stripe: String(style.stripe || 'off'), radius: String(style.radius || 'square') };
  })();
  const setTableStyleProp = (patch: { border?: string; stripe?: string; radius?: string }) => {
    if (!cellMenu) return;
    const previous = (tableStyles || {})[cellMenu.blockId] || {};
    const next = { ...(tableStyles || {}), [cellMenu.blockId]: { ...previous, ...patch } };
    onTableStylesChange?.(next);
    tableStylesRef.current = next;
    window.requestAnimationFrame(syncLayoutDom);
    setCellMenu((prev) => (prev ? { ...prev } : prev));
  };
  const onEditorContextMenu = (e: ReactMouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const cell = target.closest?.('td, th') as HTMLTableCellElement | null;
    if (cell) {
      const row = cell.parentElement as HTMLTableRowElement | null;
      const table = cell.closest('table');
      const blockId = cell.closest('.bn-block-outer')?.getAttribute('data-id') || '';
      if (!row || !table || !blockId) return;
      e.preventDefault();
      e.stopPropagation();
      const columnIndex = Array.from(row.cells).slice(0, cell.cellIndex).reduce((n, c) => n + Math.max(1, c.colSpan || 1), 0);
      let canSplit = false;
      try { const ext = (editor as any).getExtension?.('table-behavior'); canSplit = !!ext?.canSplitCell?.({ id: blockId, targetCell: { row: row.rowIndex, col: columnIndex } }); } catch { /* ignore */ }
      setBlockMenu(null);
      setCellMenuMode('root');
      setCellColorAxis('cell');
      setCellMenu({ x: Math.min(window.innerWidth - 200, e.clientX), y: Math.min(window.innerHeight - 240, e.clientY), blockId, rowIndex: row.rowIndex, columnIndex, canSplit });
      return;
    }
    const outer = target.closest?.('.bn-block-outer') as HTMLElement | null;
    const blockId = outer?.getAttribute('data-id') || '';
    if (!outer || !blockId) return;
    e.preventDefault();
    e.stopPropagation();
    setCellMenu(null);
    setBlockCopyTip(null);
    setBlockMenuMode('root');
    try { setBlockMenuType(String((editor as any).getBlock?.(blockId)?.type || '')); } catch { setBlockMenuType(''); }
    setBlockMenu({ x: Math.min(window.innerWidth - 244, e.clientX), y: Math.min(window.innerHeight - 360, e.clientY), blockId });
  };
  const blockPlainText = (content: any): string => {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    return content.map((part: any) => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : blockPlainText(part?.content))).join('');
  };
  const runBlockCommand = async (command: 'paragraph-before' | 'paragraph-after' | 'move-up' | 'move-down' | 'delete' | 'copy-text' | 'copy-link' | 'copy-block' | 'cut-block' | 'duplicate') => {
    if (!blockMenu) return;
    const block = (editor as any).getBlock?.(blockMenu.blockId);
    const flash = (kind: 'text' | 'link' | 'block') => {
      setBlockCopyTip(kind);
      window.setTimeout(() => setBlockCopyTip((prev) => (prev === kind ? null : prev)), 1200);
    };
    try {
      if (block) {
        if (command === 'copy-text') {
          const ok = await copyPlainText(blockPlainText(block.content));
          if (ok) flash('text');
          return;
        }
        if (command === 'copy-block' || command === 'cut-block') {
          let markdown = '';
          try { markdown = String((editor as any).blocksToMarkdownLossy?.([block]) || ''); } catch { /* ignore */ }
          if (!markdown) markdown = blockPlainText(block.content);
          const ok = await copyPlainText(markdown);
          if (!ok) return;
          if (command === 'copy-block') { flash('block'); return; }
          try { (editor as any).removeBlocks([block]); } catch { /* ignore */ }
          setBlockMenu(null);
          return;
        }
        if (command === 'copy-link') {
          const ok = await copyPlainText(window.location.origin + '/doc/' + encodeURIComponent(docId) + '#block-' + encodeURIComponent(blockMenu.blockId));
          if (ok) flash('link');
          return;
        }
        if (command === 'paragraph-before' || command === 'paragraph-after') {
          (editor as any).insertBlocks([{ type: 'paragraph' }], block, command === 'paragraph-before' ? 'before' : 'after', { updateSelection: true });
        } else if (command === 'move-up') (editor as any).moveBlocksUp?.(blockMenu.blockId);
        else if (command === 'move-down') (editor as any).moveBlocksDown?.(blockMenu.blockId);
        else if (command === 'duplicate') {
          const clone = (source: any): any => {
            const out: any = { type: source.type, props: { ...(source.props || {}) } };
            if (source.content !== undefined) out.content = typeof source.content === 'object' ? JSON.parse(JSON.stringify(source.content)) : source.content;
            if (Array.isArray(source.children) && source.children.length) out.children = source.children.map(clone);
            return out;
          };
          (editor as any).insertBlocks([clone(block)], block, 'after', { updateSelection: true });
        } else if (command === 'delete') (editor as any).removeBlocks([block]);
      }
    } catch { /* ignore */ }
    setBlockMenu(null);
  };
  const convertBlock = (type: string, extraProps: Record<string, any> = {}) => {
    if (!blockMenu) return;
    try {
      const block = (editor as any).getBlock?.(blockMenu.blockId);
      if (block) (editor as any).updateBlock(block, { type, props: { ...block.props, ...extraProps } });
    } catch { /* ignore */ }
    setBlockMenu(null);
    setBlockMenuMode('root');
  };
  const setImageCropProp = (patch: { cwRatio?: string; cwCrop?: string }) => {
    if (!blockMenu) return;
    try {
      const block = (editor as any).getBlock?.(blockMenu.blockId);
      if (block?.type === 'image') (editor as any).updateBlock(block, { props: { ...block.props, ...patch } });
    } catch { /* ignore */ }
  };
  const activeImageRatio = blockMenu ? String((editor as any).getBlock?.(blockMenu.blockId)?.props?.cwRatio || 'original') : 'original';
  const activeImageCrop = blockMenu ? String((editor as any).getBlock?.(blockMenu.blockId)?.props?.cwCrop || 'center') : 'center';
  const cloneBlockForGroup = (source: any): any => {
    const out: any = { type: source.type, props: { ...(source.props || {}) } };
    if (source.content !== undefined) out.content = typeof source.content === 'object' ? JSON.parse(JSON.stringify(source.content)) : source.content;
    if (Array.isArray(source.children) && source.children.length) out.children = source.children.map(cloneBlockForGroup);
    return out;
  };
  const groupSelectedBlocks = () => {
    if (!blockMenu) return;
    try {
      const selection = (editor as any).getSelection?.();
      let blocks: any[] = Array.isArray(selection?.blocks) ? [...selection.blocks] : [];
      if (blocks.length < 2) {
        const current = (editor as any).getBlock?.(blockMenu.blockId);
        const next = (editor as any).getNextBlock?.(blockMenu.blockId);
        blocks = [current, next].filter(Boolean);
      }
      if (blocks.length >= 2) {
        const parentId = (editor as any).getParentBlock?.(blocks[0].id)?.id || '';
        blocks = blocks.filter((b: any) => (((editor as any).getParentBlock?.(b.id)?.id || '') === parentId));
      }
      if (blocks.length < 2) return;
      (editor as any).replaceBlocks(blocks.map((b: any) => b.id), [{ type: 'group', props: { collapsed: false }, children: blocks.map(cloneBlockForGroup) }]);
    } catch { /* ignore */ }
    setBlockMenu(null); setBlockMenuMode('root');
  };
  const ungroupBlock = () => {
    if (!blockMenu) return;
    try {
      const block = (editor as any).getBlock?.(blockMenu.blockId);
      if (block?.type === 'group') {
        const children = Array.isArray(block.children) ? block.children : [];
        if (children.length) (editor as any).replaceBlocks([block.id], children.map(cloneBlockForGroup));
        else (editor as any).removeBlocks([block]);
      }
    } catch { /* ignore */ }
    setBlockMenu(null); setBlockMenuMode('root');
  };
  const clearImageDrop = () => { document.querySelectorAll('.cw-image-drop-before, .cw-image-drop-after').forEach((el) => el.classList.remove('cw-image-drop-before', 'cw-image-drop-after')); };
  const onEditorDragStartCapture = (e: ReactDragEvent<HTMLDivElement>) => {
    const img = (e.target as HTMLElement).closest?.('img.bn-visual-media') as HTMLImageElement | null;
    const outer = img?.closest('.bn-block-outer[data-cw-image-row]') as HTMLElement | null;
    if (!img || !outer) return;
    const blockId = outer.getAttribute('data-id') || '';
    const groupEl = outer.parentElement;
    if (!blockId || !groupEl) return;
    dragImageRef.current = { blockId, groupEl };
    try { if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', blockId); } } catch { /* ignore */ }
    e.stopPropagation();
  };
  const onEditorDragOverCapture = (e: ReactDragEvent<HTMLDivElement>) => {
    const drag = dragImageRef.current;
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    try { if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'; } catch { /* ignore */ }
    const target = (e.target as HTMLElement).closest?.('.bn-block-outer[data-cw-image-row]') as HTMLElement | null;
    clearImageDrop();
    if (!target || target.parentElement !== drag.groupEl) return;
    if (target.getAttribute('data-id') === drag.blockId) return;
    const rect = target.getBoundingClientRect();
    target.classList.add(e.clientX < rect.left + rect.width / 2 ? 'cw-image-drop-before' : 'cw-image-drop-after');
  };
  const onEditorDropCapture = (e: ReactDragEvent<HTMLDivElement>) => {
    const drag = dragImageRef.current;
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    const target = (e.target as HTMLElement).closest?.('.bn-block-outer[data-cw-image-row]') as HTMLElement | null;
    clearImageDrop();
    if (!target || target.parentElement !== drag.groupEl) { dragImageRef.current = null; return; }
    const ids = Array.from(drag.groupEl.children)
      .filter((el): el is HTMLElement => el instanceof HTMLElement && el.matches('.bn-block-outer[data-cw-image-row]'))
      .map((el) => el.getAttribute('data-id') || '');
    const srcIdx = ids.indexOf(drag.blockId);
    const targetIdx = ids.indexOf(target.getAttribute('data-id') || '');
    if (srcIdx < 0 || targetIdx < 0 || srcIdx === targetIdx) { dragImageRef.current = null; return; }
    const rect = target.getBoundingClientRect();
    let dest = targetIdx + (e.clientX >= rect.left + rect.width / 2 ? 1 : 0);
    if (srcIdx < dest) dest -= 1;
    try {
      if (dest > srcIdx) for (let i = srcIdx; i < dest; i++) (editor as any).moveBlocksDown?.(drag.blockId);
      else if (dest < srcIdx) for (let i = srcIdx; i > dest; i--) (editor as any).moveBlocksUp?.(drag.blockId);
    } catch { /* ignore */ }
    dragImageRef.current = null;
  };
  const onEditorDragEnd = () => { dragImageRef.current = null; clearImageDrop(); };
  const onEditorMouseDownCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    const img = (e.target as HTMLElement).closest?.('img.bn-visual-media');
    if (img && img.closest('.bn-block-outer[data-cw-image-row]')) e.stopPropagation();
  };
  const cellTarget = cellMenu ? { id: cellMenu.blockId, targetCell: { row: cellMenu.rowIndex, col: cellMenu.columnIndex } } : null;
  let activeCellBg = 'default';
  let activeRowHeader = false;
  let activeColHeader = false;
  if (cellTarget) {
    try {
      const ext = (editor as any).getExtension?.('table-behavior');
      activeCellBg = String(ext?.getHandleColors?.({ ...cellTarget, axis: cellColorAxis })?.backgroundColor || 'default');
      activeRowHeader = Boolean(ext?.getHeaderAtHandle?.({ ...cellTarget, axis: 'row' }));
      activeColHeader = Boolean(ext?.getHeaderAtHandle?.({ ...cellTarget, axis: 'column' }));
    } catch { /* ignore */ }
  }
  const hostPage = hostRef.current?.closest('.doc-page') as HTMLElement | null;
  const isDarkDoc = hostPage ? hostPage.classList.contains('theme-page') : (typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark');
  let groupUsesSelection = false;
  let canGroupBlock = false;
  if (blockMenu && blockMenuType !== 'group') {
    try {
      groupUsesSelection = ((editor as any).getSelection?.()?.blocks?.length || 0) >= 2;
      canGroupBlock = groupUsesSelection || Boolean((editor as any).getNextBlock?.(blockMenu.blockId));
    } catch { /* ignore */ }
  }
  return (
    <DocNavContext.Provider value={navValue}>
      <div className='editor-host' ref={hostRef} style={{ visibility: revealed ? 'visible' : 'hidden' }} onMouseMove={onEditorMouseMove} onMouseLeave={onEditorMouseLeave} onMouseDownCapture={onEditorMouseDownCapture} onContextMenu={onEditorContextMenu} onDragStartCapture={onEditorDragStartCapture} onDragOverCapture={onEditorDragOverCapture} onDropCapture={onEditorDropCapture} onDragEnd={onEditorDragEnd} onDoubleClick={(e) => {
        const img = (e.target as HTMLElement).closest?.('img.bn-visual-media') as HTMLImageElement | null;
        if (!img) return;
        const imgs = Array.from(hostRef.current?.querySelectorAll('img.bn-visual-media') || []) as HTMLImageElement[];
        const items = imgs.map((el) => {
          const outer = el.closest('.bn-block-outer');
          const id = outer?.getAttribute('data-id') || '';
          let caption = '';
          try { caption = String((editor as any).getBlock?.(id)?.props?.caption || ''); } catch { /* ignore */ }
          return { blockId: id, src: el.currentSrc || el.src, alt: el.alt || '', caption };
        });
        const index = Math.max(0, imgs.indexOf(img));
        setLightbox({ items: items.length ? items : [{ blockId: '', src: img.currentSrc || img.src, alt: img.alt || '', caption: '' }], index, zoomed: false });
      }}>
        <BlockNoteView editor={editor} theme='light' onChange={handleChange} slashMenu={false}>
          <SuggestionMenuController triggerCharacter='@' getItems={getMentionItems} />
          <SuggestionMenuController triggerCharacter='/' getItems={getSlashItems} shouldOpen={(tr: any) => !tr.selection.$from.parent.type.isInGroup('tableContent')} />
        </BlockNoteView>
        {blockHover && !blockMenu ? (
          <button type='button' className='cw-block-hover-btn' style={{ left: blockHover.x, top: blockHover.y }} title='块操作菜单' aria-label='块操作菜单' onMouseDown={(e) => e.stopPropagation()} onClick={() => {
            try {
              const block = (editor as any).getBlock?.(blockHover.blockId);
              setCellMenu(null);
              setBlockCopyTip(null);
              setBlockMenuMode('root');
              setBlockMenuType(String(block?.type || ''));
              setBlockMenu({ x: Math.max(8, blockHover.x - 226), y: Math.max(8, Math.min(window.innerHeight - 360, blockHover.y)), blockId: blockHover.blockId });
            } catch { /* ignore */ }
          }}><MoreHorizontal size={15} /></button>
        ) : null}
        <CodeBlockOverlay hostRef={hostRef} />
        <TableColumnResizeOverlay hostRef={hostRef} editor={editor} />
        {linkedRect ? <div className='cw-block-linked-ring' style={{ top: linkedRect.top, left: linkedRect.left, width: linkedRect.width, height: linkedRect.height }} /> : null}
      </div>
      {linkMenu ? (
        <div className='cw-link-menu' style={{ left: linkMenu.x, top: linkMenu.y }} onMouseDown={(e) => e.stopPropagation()}>
          {linkEditing ? (
            <div className='cw-link-edit'>
              <input autoFocus value={linkDraft} onChange={(e) => setLinkDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyLinkEdit(); } if (e.key === 'Escape') setLinkMenu(null); }} />
              <button onClick={applyLinkEdit}>保存</button>
            </div>
          ) : (
            <>
              <button className='cw-link-edit-btn' onClick={() => setLinkEditing(true)}>编辑链接</button>
              <button className='cw-link-icon-btn' title='打开链接' onClick={() => { const u = linkMenu.url; setLinkMenu(null); openLinkTarget(u); }}><ExternalLink size={15} /></button>
              <button className='cw-link-icon-btn' title={linkCopied ? '已复制' : '复制链接'} onClick={() => void copyLinkUrl()}>{linkCopied ? <Check size={15} /> : <Copy size={15} />}</button>
              <button className='cw-link-edit-btn cw-link-remove' onClick={removeLink}>移除链接</button>
            </>
          )}
        </div>
      ) : null}
      {cellMenu ? (
        <div className={'cw-table-ctx' + (cellMenuMode === 'style' ? ' cw-table-ctx-style' : '')} style={{ left: cellMenu.x, top: cellMenu.y }} onMouseDown={(e) => e.stopPropagation()}>
          {cellMenuMode === 'table' ? (
            <>
              <div className='cw-block-ctx-title'>表格样式</div>
              <div className='cw-crop-label'>边框</div>
              <div className='cw-table-axis'>
                {[['grid', '网格'], ['rows', '仅横线'], ['none', '无边框']].map(([value, label]) => (
                  <button key={value} type='button' className={'cw-crop-option' + (activeTableStyle.border === value ? ' cw-crop-option-active' : '')} onClick={() => setTableStyleProp({ border: value })}>{label}</button>
                ))}
              </div>
              <div className='cw-crop-label'>样式</div>
              <div className='cw-table-axis'>
                <button type='button' className={'cw-crop-option' + (activeTableStyle.stripe === 'on' ? ' cw-crop-option-active' : '')} onClick={() => setTableStyleProp({ stripe: activeTableStyle.stripe === 'on' ? 'off' : 'on' })}>{activeTableStyle.stripe === 'on' ? '条纹行：开' : '条纹行：关'}</button>
                <button type='button' className={'cw-crop-option' + (activeTableStyle.radius === 'rounded' ? ' cw-crop-option-active' : '')} onClick={() => setTableStyleProp({ radius: activeTableStyle.radius === 'rounded' ? 'square' : 'rounded' })}>{activeTableStyle.radius === 'rounded' ? '圆角' : '直角'}</button>
              </div>
              <div className='cw-code-menu-sep' />
              <button className='cw-code-menu-item' onClick={() => setCellMenuMode('root')}>返回</button>
            </>
          ) : cellMenuMode === 'style' ? (
            <>
              <div className='cw-block-ctx-title'>单元格样式</div>
              <div className='cw-crop-label'>背景颜色</div>
              <div className='cw-table-axis'>
                {[['cell', '单元格'], ['row', '整行'], ['column', '整列']].map(([value, label]) => (
                  <button key={value} type='button' className={'cw-crop-option' + (cellColorAxis === value ? ' cw-crop-option-active' : '')} onClick={() => setCellColorAxis(value as 'cell' | 'row' | 'column')}>{label}</button>
                ))}
              </div>
              <div className='cw-table-color-grid'>
                {TABLE_CELL_COLORS.map((c) => (
                  <button key={c.value} type='button' className={'cw-table-color-option' + (activeCellBg === c.value ? ' active' : '')} title={'背景色：' + c.label} aria-label={'背景色：' + c.label} onClick={() => runTableCellColor(c.value)}>
                    <span className='cw-table-color-dot' style={{ background: isDarkDoc ? c.dark : c.hex }} />
                  </button>
                ))}
              </div>
              <div className='cw-code-menu-sep' />
              <button className='cw-code-menu-item' onClick={() => toggleTableCellHeader('row')}>{activeRowHeader ? '取消行表头' : '设为行表头'}</button>
              <button className='cw-code-menu-item' onClick={() => toggleTableCellHeader('column')}>{activeColHeader ? '取消列表头' : '设为列表头'}</button>
              <div className='cw-code-menu-sep' />
              <button className='cw-code-menu-item' onClick={() => setCellMenuMode('root')}>返回</button>
            </>
          ) : (
            <>
              <button className='cw-code-menu-item' onClick={() => runTableCellCommand('row-before')}>在上方插入行</button>
              <button className='cw-code-menu-item' onClick={() => runTableCellCommand('row-after')}>在下方插入行</button>
              <button className='cw-code-menu-item' onClick={() => runTableCellCommand('row-delete')}>删除行</button>
              <div className='cw-code-menu-sep' />
              <button className='cw-code-menu-item' onClick={() => runTableCellCommand('col-before')}>在左侧插入列</button>
              <button className='cw-code-menu-item' onClick={() => runTableCellCommand('col-after')}>在右侧插入列</button>
              <button className='cw-code-menu-item' onClick={() => runTableCellCommand('col-delete')}>删除列</button>
              {cellMenu.canSplit ? (
                <>
                  <div className='cw-code-menu-sep' />
                  <button className='cw-code-menu-item' onClick={() => runTableCellCommand('split')}>拆分单元格</button>
                </>
              ) : null}
              <div className='cw-code-menu-sep' />
              <button className='cw-code-menu-item' onClick={() => setCellMenuMode('style')}>单元格样式…</button>
              <button className='cw-code-menu-item' onClick={() => setCellMenuMode('table')}>表格样式…</button>
            </>
          )}
        </div>
      ) : null}
      {blockMenu ? (
        <div className={'cw-block-ctx' + (blockMenuMode === 'crop' ? ' cw-block-ctx-crop' : '')} style={{ left: blockMenu.x, top: blockMenu.y }} onMouseDown={(e) => e.stopPropagation()}>
          {blockMenuMode === 'crop' ? (
            <>
              <div className='cw-block-ctx-title'>比例与裁剪</div>
              <div className='cw-crop-label'>图片比例</div>
              <div className='cw-crop-grid'>
                {[['original', '原始'], ['1:1', '1:1'], ['4:3', '4:3'], ['3:2', '3:2'], ['16:9', '16:9'], ['9:16', '9:16'], ['3:4', '3:4']].map(([value, label]) => (
                  <button key={value} type='button' className={'cw-crop-option' + (activeImageRatio === value ? ' cw-crop-option-active' : '')} onClick={() => setImageCropProp({ cwRatio: value })}>{label}</button>
                ))}
              </div>
              <div className='cw-crop-label'>裁剪位置</div>
              <div className='cw-crop-grid'>
                {[['center', '居中'], ['top', '顶部'], ['bottom', '底部'], ['left', '左侧'], ['right', '右侧']].map(([value, label]) => (
                  <button key={value} type='button' className={'cw-crop-option' + (activeImageCrop === value ? ' cw-crop-option-active' : '')} onClick={() => setImageCropProp({ cwCrop: value })}>{label}</button>
                ))}
              </div>
              {activeImageRatio === 'original' ? <div className='cw-crop-hint'>选择比例后可调整裁剪位置</div> : null}
              <div className='cw-code-menu-sep' />
              <button className='cw-code-menu-item' onClick={() => setBlockMenuMode('root')}>返回</button>
            </>
          ) : blockMenuMode === 'convert' ? (
            <>
              <div className='cw-block-ctx-title'>转换为</div>
              <button className='cw-code-menu-item' onClick={() => convertBlock('paragraph')}>段落</button>
              <button className='cw-code-menu-item' onClick={() => convertBlock('heading', { level: 1 })}>标题 1</button>
              <button className='cw-code-menu-item' onClick={() => convertBlock('heading', { level: 2 })}>标题 2</button>
              <button className='cw-code-menu-item' onClick={() => convertBlock('heading', { level: 3 })}>标题 3</button>
              <div className='cw-code-menu-sep' />
              <button className='cw-code-menu-item' onClick={() => convertBlock('bulletListItem')}>项目符号列表</button>
              <button className='cw-code-menu-item' onClick={() => convertBlock('numberedListItem')}>编号列表</button>
              <button className='cw-code-menu-item' onClick={() => convertBlock('checkListItem')}>待办列表</button>
              <button className='cw-code-menu-item' onClick={() => convertBlock('toggleListItem')}>折叠列表</button>
              <button className='cw-code-menu-item' onClick={() => convertBlock('quote')}>引用</button>
              <div className='cw-code-menu-sep' />
              <button className='cw-code-menu-item' onClick={() => setBlockMenuMode('root')}>返回</button>
            </>
          ) : (
            <>
              <button className='cw-code-menu-item' onClick={() => void runBlockCommand('paragraph-before')}>在上方插入段落</button>
              <button className='cw-code-menu-item' onClick={() => void runBlockCommand('paragraph-after')}>在下方插入段落</button>
              <div className='cw-code-menu-sep' />
              <button className='cw-code-menu-item' onClick={() => void runBlockCommand('move-up')}>上移</button>
              <button className='cw-code-menu-item' onClick={() => void runBlockCommand('move-down')}>下移</button>
              <div className='cw-code-menu-sep' />
              <button className='cw-code-menu-item' onClick={() => void runBlockCommand('copy-text')}>{blockCopyTip === 'text' ? '已复制文本' : '复制文本'}</button>
              <button className='cw-code-menu-item' onClick={() => void runBlockCommand('copy-link')}>{blockCopyTip === 'link' ? '已复制块链接' : '复制块链接'}</button>
              <button className='cw-code-menu-item' onClick={() => void runBlockCommand('copy-block')}>{blockCopyTip === 'block' ? '已复制块' : '复制块'}</button>
              <button className='cw-code-menu-item' onClick={() => void runBlockCommand('cut-block')}>剪切块</button>
              <button className='cw-code-menu-item' onClick={() => void runBlockCommand('duplicate')}>创建副本</button>
              {blockMenuType === 'image' ? <button className='cw-code-menu-item' onClick={() => setBlockMenuMode('crop')}>比例与裁剪…</button> : null}
              {['paragraph', 'heading', 'bulletListItem', 'numberedListItem', 'checkListItem', 'toggleListItem', 'quote'].includes(blockMenuType) ? (
                <button className='cw-code-menu-item' onClick={() => setBlockMenuMode('convert')}>转换为…</button>
              ) : null}
              {blockMenuType === 'group' ? (
                <button className='cw-code-menu-item' onClick={ungroupBlock}>取消组合</button>
              ) : canGroupBlock ? (
                <button className='cw-code-menu-item' onClick={groupSelectedBlocks}>{groupUsesSelection ? '组合选中块' : '与下方块组合'}</button>
              ) : null}
              <div className='cw-code-menu-sep' />
              <button className='cw-code-menu-item cw-code-menu-danger' onClick={() => void runBlockCommand('delete')}>删除</button>
            </>
          )}
        </div>
      ) : null}
      {lightbox && currentImage ? (
        <div className='cw-lightbox' role='dialog' aria-label='图片预览' onClick={() => setLightbox(null)}>
          <div className='cw-lightbox-tools' onClick={(e) => e.stopPropagation()}>
            {lightbox.items.length > 1 ? (
              <>
                <button type='button' className='cw-lightbox-tool cw-lightbox-nav prev' title='上一张' onClick={() => stepLightbox(-1)}><ChevronLeft size={18} /></button>
                <span className='cw-lightbox-count'>{lightbox.index + 1} / {lightbox.items.length}</span>
                <button type='button' className='cw-lightbox-tool cw-lightbox-nav next' title='下一张' onClick={() => stepLightbox(1)}><ChevronRight size={18} /></button>
              </>
            ) : null}
            <button type='button' className='cw-lightbox-tool' title={lightbox.zoomed ? '还原大小' : '放大'} onClick={toggleLightboxZoom}>{lightbox.zoomed ? <ZoomOut size={17} /> : <ZoomIn size={17} />}</button>
            <a className='cw-lightbox-tool' title='下载图片' href={currentImage.src} download={currentImage.alt || 'image'} onClick={(e) => e.stopPropagation()}><Download size={17} /></a>
            <button type='button' className='cw-lightbox-tool' title='关闭' onClick={() => setLightbox(null)}><X size={18} /></button>
          </div>
          <div className='cw-lightbox-panel' onClick={(e) => e.stopPropagation()}>
            <div className={'cw-lightbox-image-wrap' + (lightbox.zoomed ? ' zoomed' : '')}>
              <img src={currentImage.src} alt={currentImage.alt} />
            </div>
            <div className='cw-lightbox-fields'>
              <label><span>说明</span><input value={currentImage.caption} placeholder='添加图片说明' onChange={(e) => updateImageField('caption', e.target.value)} /></label>
              <label><span>替代文本</span><input value={currentImage.alt} placeholder='描述图片内容' onChange={(e) => updateImageField('name', e.target.value)} /></label>
            </div>
          </div>
        </div>
      ) : null}
      {codeFullscreen ? (
        <div className='cw-code-fs' role='dialog' aria-label='代码块全屏'>
          <div className='cw-code-fs-bar'>
            <span>{codeFullscreen.label}</span>
            <div className='cw-code-fs-actions'>
              <button title='复制代码' onClick={() => void copyPlainText(codeFullscreen.text)}><Copy size={15} /></button>
              <button title='关闭' onClick={() => setCodeFullscreen(null)}><X size={18} /></button>
            </div>
          </div>
          <pre className='cw-code-fs-code'><code dangerouslySetInnerHTML={{ __html: codeFullscreen.html }} /></pre>
        </div>
      ) : null}
      {codeTip ? (
        <div className='cw-code-toolbar' style={{ top: codeTip.top, left: codeTip.left }} onMouseEnter={cancelCodeHide} onMouseLeave={scheduleCodeHide}>
          <button className='cw-code-more' title='代码块操作' onMouseDown={(e) => e.preventDefault()} onClick={() => setCodeMenuOpen((v) => !v)}><MoreHorizontal size={16} /></button>
        </div>
      ) : null}
      {codeTip && codeMenuOpen ? (
        <div className='cw-code-menu' style={{ top: codeTip.top + 32, left: Math.max(8, codeTip.left - 150) }} onMouseEnter={cancelCodeHide} onMouseLeave={scheduleCodeHide}>
          <label className='cw-code-lang'><span>语言</span><select className='cw-code-language-select' value={codeTip.language} onChange={(e) => changeCodeLanguage(e.target.value)}>
            {CODE_LANGS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            {!CODE_LANGS.some(([value]) => value === codeTip.language) ? <option value={codeTip.language}>{codeLabel(codeTip.language)}</option> : null}
          </select></label>
          <label className='cw-code-lang'><span>主题</span><select className='cw-code-theme-select' value={codeTip.theme} onChange={(e) => changeCodeTheme(e.target.value)}>
            <option value='auto'>跟随应用</option>
            <option value='light'>浅色</option>
            <option value='dark'>深色</option>
          </select></label>
          <button className='cw-code-menu-item' onClick={openReminderEditor}>提醒我…</button>
          <button className='cw-code-menu-item' onClick={openCodeFullscreen}><Maximize2 size={14} /> 全屏模式</button>
          <button className='cw-code-menu-item' onClick={() => insertCodeSibling('before')}><ArrowUp size={14} /> 在上方插入区块</button>
          <button className='cw-code-menu-item' onClick={() => insertCodeSibling('after')}><ArrowDown size={14} /> 在下方插入区块</button>
          <button className='cw-code-menu-item' onClick={() => void copyCode()}>{codeCopied ? <Check size={14} /> : <Copy size={14} />} {codeCopied ? '已复制代码' : '复制代码'}</button>
          <button className='cw-code-menu-item' onClick={() => void copyCodeBlockLink()}>{codeLinkCopied ? <Check size={14} /> : <Link2 size={14} />} {codeLinkCopied ? '已复制区块链接' : '复制区块链接'}</button>
          <div className='cw-code-menu-sep' />
          <button className='cw-code-menu-item cw-code-menu-danger' onClick={deleteCodeBlock}><Trash2 size={14} /> 删除</button>
        </div>
      ) : null}
      {reminderEditor ? (
        <div className='cw-reminder-backdrop' onClick={() => setReminderEditor(null)}>
          <div className='cw-reminder-panel' role='dialog' aria-label='设置代码块提醒' onClick={(e) => e.stopPropagation()}>
            <div className='cw-reminder-title'>提醒我</div>
            <div className='cw-reminder-sub'>{reminderEditor.title}</div>
            <input type='datetime-local' step={1} value={reminderEditor.value} onChange={(e) => setReminderEditor((prev) => (prev ? { ...prev, value: e.target.value } : prev))} onKeyDown={(e) => { if (e.key === 'Escape') setReminderEditor(null); }} />
            <div className='cw-reminder-actions'>
              {reminderEditor.hadReminder ? <button type='button' className='cw-reminder-clear' onClick={() => saveReminder('')}>清除提醒</button> : null}
              <button type='button' onClick={() => setReminderEditor(null)}>取消</button>
              <button type='button' className='cw-reminder-save' onClick={() => saveReminder(reminderEditor.value)}>保存提醒</button>
            </div>
          </div>
        </div>
      ) : null}
      {reminderAlert ? (
        <div className='cw-reminder-alert' role='alert'>
          <span>{reminderAlert}</span>
          <button type='button' onClick={() => setReminderAlert(null)}>关闭</button>
        </div>
      ) : null}
    </DocNavContext.Provider>
  );
}
