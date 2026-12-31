import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, FormEvent, ReactNode } from 'react';
import { unzipSync } from 'fflate';
import {
  AlertCircle, AlignCenter, AlignJustify, AlignLeft, AlignRight, ArrowLeft, ArrowRight, Bold, Check, ChevronDown, ChevronRight, Code, Copy, Database, Download, ExternalLink, Feather, FilePlus, FileText, Folder, FolderOpen, FolderPlus, Hash, Image as ImageIcon, Inbox, IndentDecrease, IndentIncrease, Info, Italic,
  History, LayoutTemplate, Link, List, ListOrdered, ListTodo, Loader2, LogOut, MessageSquarePlus, Monitor, Moon, MoreHorizontal, Palette, Paperclip, Pencil, Plus, Search, Sigma, Smile, SmilePlus, Star, Strikethrough, Sun, Trash2, Type, Underline, Eraser, Upload, Users, Workflow, X,
} from 'lucide-react';
import { api, ApiError } from './api';
import { docPath, parseDocRoute } from './routing';
import type { SaveState } from './EditorPane';

const DocGallery = lazy(() => import('./DocGallery'));
const EditorPane = lazy(() => import('./EditorPane'));

type DocMeta = {
  id: string; title: string; icon: string; cover: string; spaceId: string; folderId: string;
  isStarred: boolean; pinned: boolean; parentId?: string; deletedAt?: number; tags: string[]; createdAt: number; updatedAt: number; preview: string; snippet?: string;
  pageStyle?: Record<string, string>; previewBlocks?: any[];
};
type Annotation = { id: string; kind: 'comment' | 'reaction'; quote: string; blockId?: string; text?: string; emoji?: string; createdAt: number };
type Doc = { id: string; title: string; icon: string; cover: string; spaceId: string; folderId: string; isStarred: boolean; pinned: boolean; parentId?: string; deletedAt?: number; tags: string[]; pageStyle?: Record<string, string>; annotations?: Annotation[]; tableStyles?: Record<string, { border?: string; stripe?: string; radius?: string }>; blocks: any[]; createdAt: number; updatedAt: number };
const EMPTY_TABLE_STYLES: Record<string, { border?: string; stripe?: string; radius?: string }> = {};
type InspectorTab = 'insert' | 'format' | 'style' | 'info' | 'comments';
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function highlightMatch(text: string, query: string): ReactNode {
  const terms = Array.from(new Set(query.trim().toLowerCase().split(/\s+/).filter(Boolean))).slice(0, 6).map(escapeRe);
  if (!terms.length || !text) return text;
  const re = new RegExp('(' + terms.join('|') + ')', 'gi');
  return text.split(re).map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part));
}
type VersionInfo = { id: number; docId: string; title: string; reason: string; createdAt: number; textLength: number };
type BackupInfo = { name: string; size: number; createdAt: number };
type Space = { id: string; name: string; icon: string; createdAt: number };
type Folder = { id: string; name: string; icon: string; parentId: string; spaceId: string; createdAt: number; updatedAt: number };
type TemplateInfo = { id: string; name: string; category: string; icon: string; blockCount: number };
type ViewFilter = { kind: 'all' } | { kind: 'starred' } | { kind: 'folder'; id: string } | { kind: 'tag'; tag: string };
type Toast = { msg: string; kind: 'ok' | 'err' };

const COVER_PRESETS = [
  { id: 'sunset', name: '日落', css: 'linear-gradient(135deg, #ff9a8b 0%, #ff6a88 45%, #ff99ac 100%)' },
  { id: 'ocean', name: '海洋', css: 'linear-gradient(135deg, #2193b0, #6dd5ed)' },
  { id: 'aurora', name: '极光', css: 'linear-gradient(135deg, #0f2027, #2c5364 50%, #4ca1af)' },
  { id: 'lavender', name: '薰衣草', css: 'linear-gradient(135deg, #a18cd1, #fbc2eb)' },
  { id: 'forest', name: '森林', css: 'linear-gradient(135deg, #134e5e, #71b280)' },
  { id: 'sand', name: '暖沙', css: 'linear-gradient(135deg, #f6d365, #fda085)' },
  { id: 'night', name: '夜空', css: 'linear-gradient(135deg, #1e3c72, #2a5298)' },
  { id: 'rose', name: '玫瑰', css: 'linear-gradient(135deg, #ee9ca7, #ffdde1)' },
];
const EMOJIS = ['📄','📝','📚','📖','🗒️','🗂️','📌','📎','✅','🎯','💡','🔥','⭐','❤️','🌱','🌿','🍀','🌸','🌈','☀️','🌙','🧠','🎨','🎵','🎬','📷','🏠','🏡','✈️','🌍','💼','🎓','🧩','🛠️','🔧','🔖','📅','📊','📈','💬','☕','🍰','🐱','🐶','🎉','🚀','⚡','🧘'];
const ASSET_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.mp4', '.webm', '.mov', '.mp3', '.wav', '.m4a', '.pdf'];
const FONTS = [{ label: '系统', value: 'system' }, { label: '衬线', value: 'system-serif' }, { label: '等宽', value: 'system-mono' }, { label: '圆体', value: 'system-rounded' }];
const STYLE_PRESETS = [
  { id: 'original', name: 'Original', sheet: '#ffffff', pageBg: '#f3f1ed', text: '#1f2225', font: 'system', separator: 'line' },
  { id: 'geometric', name: 'Geometric', sheet: '#efedf1', pageBg: '#e7e6ea', text: '#2c2d30', font: 'system-mono', separator: 'doodle' },
  { id: 'morning', name: 'Morning', sheet: '#f3ede9', pageBg: '#d9e0e3', text: '#5f5b4e', font: 'system-serif', separator: 'doodle' },
  { id: 'paper', name: 'Paper', sheet: '#faf6ec', pageBg: '#ece5d8', text: '#3b3a36', font: 'system-serif', separator: 'line' },
  { id: 'mint', name: 'Mint', sheet: '#f2f7f4', pageBg: '#dfeae4', text: '#26362f', font: 'system', separator: 'dashed' },
];
const styleHeroBg = (id: string, pageBg: string, sheetBg: string): string => {
  if (id === 'geometric') return 'repeating-linear-gradient(135deg, #1f1f22 0 12%, #f4f3f5 12% 24%)';
  if (id === 'morning') return 'linear-gradient(160deg, #d9e0e3, #f5dab9 55%, #f8cac6)';
  if (id === 'paper') return 'linear-gradient(160deg, #e7dcc8, #faf6ec)';
  if (id === 'mint') return 'linear-gradient(160deg, #cfe3da, #f2f7f4)';
  return `linear-gradient(160deg, ${pageBg}, ${sheetBg})`;
};
const REACTIONS = ['👍', '❤️', '😂', '🎉', '👀', '🙏'];
const DOC_COLORS = [{ label: '默认', value: '' }, { label: '白', value: '#ffffff' }, { label: '纸灰', value: '#efedf1' }, { label: '暖白', value: '#faf6ec' }, { label: '暖黄', value: '#f8eed5' }, { label: '浅蓝', value: '#eef3fa' }, { label: '浅绿', value: '#eef6f0' }, { label: '浅粉', value: '#fbf0f3' }, { label: '深灰', value: '#1f1f1f' }, { label: '墨黑', value: '#111111' }, { label: '深蓝', value: '#172133' }, { label: '深棕', value: '#241d18' }];
const PAGE_BGS = [{ label: '默认', value: '' }, { label: '暖灰', value: '#e7e6ea' }, { label: '浅灰', value: '#f3f4f6' }, { label: '暖黄', value: '#f8eed5' }, { label: '浅蓝', value: '#eef5ff' }, { label: '浅绿', value: '#eefaf1' }, { label: '浅粉', value: '#fff0f5' }, { label: '深灰', value: '#2c2c2e' }, { label: '深黑', value: '#161616' }];
const TEXT_COLORS = [{ label: '默认', value: '' }, { label: '深灰', value: '#2c2d30' }, { label: '黑', value: '#111111' }, { label: '灰', value: '#6e6e73' }, { label: '棕', value: '#775225' }, { label: '红', value: '#a23b2a' }, { label: '橙', value: '#b25e09' }, { label: '黄', value: '#8a6d00' }, { label: '绿', value: '#2e6b3f' }, { label: '蓝', value: '#1f5fa8' }, { label: '紫', value: '#5b3a9e' }, { label: '粉', value: '#a83a6e' }, { label: '浅灰', value: '#c7c7cc' }, { label: '白', value: '#f5f5f7' }];
const BLOCK_BGS = [{ label: '无', value: 'default', css: 'transparent' }, { label: '灰', value: 'gray', css: '#e9e8eb' }, { label: '棕', value: 'brown', css: '#e9e5e3' }, { label: '红', value: 'red', css: '#fbe4e4' }, { label: '橙', value: 'orange', css: '#f6e9d9' }, { label: '黄', value: 'yellow', css: '#fbf3db' }, { label: '绿', value: 'green', css: '#ddedea' }, { label: '蓝', value: 'blue', css: '#ddebf1' }, { label: '紫', value: 'purple', css: '#eae4f2' }, { label: '粉', value: 'pink', css: '#f4dfeb' }];
const INLINE_TEXT_COLORS = [{ label: '默认', value: 'default', css: '#1d1d1f' }, { label: '灰', value: 'gray', css: '#9b9a97' }, { label: '棕', value: 'brown', css: '#64473a' }, { label: '紫', value: 'purple', css: '#8b4fc0' }, { label: '蓝', value: 'blue', css: '#3b82f6' }, { label: '粉', value: 'pink', css: '#e0448c' }, { label: '红', value: 'red', css: '#e03e3e' }, { label: '橙', value: 'orange', css: '#e8841a' }, { label: '黄', value: 'yellow', css: '#e2b203' }, { label: '绿', value: 'green', css: '#1fa971' }];
const SEPARATORS = [{ label: '常规', value: 'line' }, { label: '虚线', value: 'dashed' }, { label: '点线', value: 'dotted' }];
const INSERT_GROUPS: { title: string; items: { label: string; preview: string; action: string; note?: string }[] }[] = [
  { title: '建议', items: [
    { label: '卡片', preview: 'card', action: 'stub', note: '卡片块尚未实现' },
    { label: '页面', preview: 'page', action: 'pageLink' },
    { label: '任务列表', preview: 'task', action: 'todo' },
    { label: '表格', preview: 'table', action: 'table' },
    { label: '白板', preview: 'whiteboard', action: 'stub', note: '白板尚未实现' },
    { label: '图片', preview: 'image', action: 'image' },
    { label: '文件', preview: 'file', action: 'file' },
    { label: '分页符', preview: 'pagebreak', action: 'pagebreak' },
  ] },
  { title: '富区块', items: [
    { label: '表格', preview: 'table', action: 'table' },
    { label: '智能链接', preview: 'smartlink', action: 'bookmark' },
    { label: '白板', preview: 'whiteboard', action: 'stub', note: '白板尚未实现' },
    { label: '代码块', preview: 'code', action: 'code' },
    { label: '公式', preview: 'formula', action: 'math' },
    { label: '行内公式', preview: 'inline-formula', action: 'inlineMath' },
    { label: 'Mermaid', preview: 'mermaid', action: 'mermaid' },
  ] },
  { title: '合集', items: [
    { label: '表格', preview: 'collection-table', action: 'stub', note: '集合数据库尚未实现' },
    { label: '图库', preview: 'collection-gallery', action: 'stub', note: '集合数据库尚未实现' },
    { label: 'Kanban', preview: 'collection-kanban', action: 'stub', note: '集合数据库尚未实现' },
  ] },
  { title: '嵌套内容', items: [
    { label: '页面', preview: 'page', action: 'pageLink' },
    { label: '卡片', preview: 'card', action: 'stub', note: '卡片块尚未实现' },
  ] },
  { title: '分隔符', items: [
    { label: '超薄', preview: 'sep-xl', action: 'divider-xl' },
    { label: '薄型', preview: 'sep-l', action: 'divider-l' },
    { label: '常规', preview: 'sep-r', action: 'divider-regular' },
    { label: '小标题', preview: 'sep-h', action: 'divider-heading' },
    { label: '分页符', preview: 'pagebreak', action: 'pagebreak' },
  ] },
  { title: '媒体', items: [
    { label: '图片', preview: 'image', action: 'image' },
    { label: 'Unsplash', preview: 'unsplash', action: 'stub', note: 'Unsplash 尚未接入' },
    { label: '文件', preview: 'file', action: 'file' },
  ] },
  { title: '列表', items: [
    { label: '无序列表', preview: 'list-bullet', action: 'bullet' },
    { label: '任务列表', preview: 'list-task', action: 'todo' },
    { label: '折叠列表', preview: 'list-toggle', action: 'toggle' },
    { label: '编号', preview: 'list-number', action: 'numbered' },
  ] },
  { title: '文本样式', items: [
    { label: '标题', preview: 'h1', action: 'h1' },
    { label: '副标题', preview: 'h2', action: 'h2' },
    { label: '中标题', preview: 'h3', action: 'h3' },
    { label: '小标题', preview: 'st', action: 'st' },
    { label: '正文', preview: 'body', action: 'paragraph' },
    { label: '说明', preview: 'ca', action: 'caption' },
  ] },
];

function InsertPreview({ kind }: { kind: string }) {
  if (kind === 'card') return <span className='pv-card'><i /></span>;
  if (kind === 'page') return <span className='pv-page'><i className='pv-img' /><i /><i /></span>;
  if (kind === 'task' || kind === 'list-task') return <ListTodo size={26} color='#2f6fed' />;
  if (kind === 'list-bullet') return <List size={26} color='#77777c' />;
  if (kind === 'list-toggle') return <ChevronRight size={26} color='#77777c' />;
  if (kind === 'list-number') return <ListOrdered size={26} color='#77777c' />;
  if (kind === 'table') return <span className='pv-grid'><i /><i /><i /><i /><i /><i /></span>;
  if (kind === 'collection-table') return <span className='pv-grid pv-colored'><i /><i /><i /><i /><i /><i /></span>;
  if (kind === 'collection-gallery') return <span className='pv-gallery'><i /><i /><i /><i /></span>;
  if (kind === 'collection-kanban') return <span className='pv-kanban'><i /><i /><i /></span>;
  if (kind === 'whiteboard') return <span className='pv-square pv-blue'><Pencil size={18} /></span>;
  if (kind === 'image') return <span className='pv-square pv-blue'><ImageIcon size={18} /></span>;
  if (kind === 'unsplash') return <span className='pv-square pv-black'><span className='pv-u'>U</span></span>;
  if (kind === 'file') return <span className='pv-square pv-blue'><Folder size={18} /></span>;
  if (kind === 'smartlink') return <span className='pv-square pv-blue'><Link size={18} /></span>;
  if (kind === 'code') return <span className='pv-square pv-green'><Code size={18} /></span>;
  if (kind === 'formula') return <span className='pv-square pv-light'><Sigma size={19} /></span>;
  if (kind === 'inline-formula') return <span className='pv-inline-math'>x²</span>;
  if (kind === 'mermaid') return <span className='pv-square pv-light'><Workflow size={19} /></span>;
  if (kind === 'pagebreak') return <span className='pv-pagebreak' />;
  if (kind.startsWith('sep-')) return <span className={'pv-sep pv-' + kind} />;
  if (['h1', 'h2', 'h3', 'st', 'body', 'ca'].includes(kind)) {
    const text = kind === 'h1' ? 'H1' : kind === 'h2' ? 'H2' : kind === 'h3' ? 'H3' : kind === 'st' ? 'St' : kind === 'body' ? 'Aa' : 'Ca';
    return <span className={'pv-text pv-' + kind}>{text}</span>;
  }
  return null;
}
const fontStack = (font?: string): string | undefined => {
  if (!font) return undefined;
  if (font.includes('mono')) return 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
  if (font.includes('serif')) return '"New York", Georgia, "Songti SC", "SimSun", serif';
  if (font.includes('rounded')) return '"SF Pro Rounded", ui-rounded, "Hiragino Maru Gothic ProN", "PingFang SC", sans-serif';
  return undefined;
};
const firstColor = (v?: string): string => ((v || '').trim().split(' ')[0] || '');
const toHexColor = (v: string | undefined, fallback: string): string => {
  const m = (v || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return fallback;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return '#' + h.toLowerCase();
};
const hexLuminance = (v?: string): number | null => {
  const m = (v || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function FolderFillIcon() {
  return <svg width='20' height='20' viewBox='0 0 24 24' fill='currentColor' aria-hidden='true'><path d='M3 6.75A2.75 2.75 0 0 1 5.75 4h3.1c.73 0 1.42.34 1.87.92l.62.8c.32.42.83.66 1.36.66h5.55A2.75 2.75 0 0 1 21 9.13v8.12A2.75 2.75 0 0 1 18.25 20H5.75A2.75 2.75 0 0 1 3 17.25V6.75Z' /></svg>;
}
function DocFillIcon() {
  return <svg width='20' height='20' viewBox='0 0 24 24' fill='none' aria-hidden='true'><path d='M6.5 3.5h7.2L20 9.2v11.3a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 20.5V6a2.5 2.5 0 0 1 2.5-2.5Z' fill='currentColor' /><path d='M8 11.2h8M8 14.4h8M8 17.6h5' stroke='rgba(255,255,255,.85)' strokeWidth='1.4' strokeLinecap='round' /></svg>;
}
function relativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const min = Math.floor(diff / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return min + ' 分钟前';
  const h = Math.floor(min / 60);
  if (h < 24) return h + ' 小时前';
  const d = Math.floor(h / 24);
  if (d < 30) return d + ' 天前';
  const m = Math.floor(d / 30);
  if (m < 12) return m + ' 个月前';
  return Math.floor(m / 12) + ' 年前';
}
function textOfBlock(b: any): string {
  const inline = (c: any): string => {
    if (!c) return '';
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return c.map(inline).join('');
    if (c.type === 'text') return String(c.text || '');
    if (c.type === 'mathInline') return String(c.props?.latex || '');
    if (c.content) return inline(c.content);
    return '';
  };
  if (!b) return '';
  let t = typeof b.content === 'string' ? b.content : inline(b.content);
  if (b.type === 'bookmark') t = [b.props?.title, b.props?.description].filter(Boolean).join(' ');
  else if (b.type === 'pageLink') t = String(b.props?.title || '');
  else if (b.type === 'image' || b.type === 'video' || b.type === 'file' || b.type === 'audio') t = String(b.props?.name || b.props?.caption || '');
  return t.replace(/\s+/g, ' ').trim();
}
function countChars(blocks: any[]): number {
  let n = 0;
  const inline = (c: any): void => { if (!c) return; if (typeof c === 'string') { n += c.replace(/\s/g, '').length; return; } if (Array.isArray(c)) { c.forEach(inline); return; } if (c.type === 'text') { n += String(c.text || '').replace(/\s/g, '').length; return; } if (c.content) inline(c.content); };
  const walk = (arr: any[]) => { for (const b of arr || []) { if (typeof b?.content === 'string') n += b.content.replace(/\s/g, '').length; else inline(b?.content); if (b?.type === 'bookmark') n += String(b.props?.title || '').length + String(b.props?.description || '').length; if (b?.type === 'pageLink') n += String(b.props?.title || '').length; walk(b?.children); } };
  walk(blocks);
  return n;
}

const fmtTime = (ts: number) => {
  const d = new Date(ts); const now = new Date();
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' });
};
const safeName = (name: string) => name.split('/').join('_').split(':').join('_').split('*').join('_').split('?').join('_').split('<').join('_').split('>').join('_').split('|').join('_').trim() || '未命名文档';
const docIdFromPath = (): string | null => parseDocRoute(window.location.pathname);
const syncDocRoute = (id: string | null, mode: 'push' | 'replace' | 'none' = 'push') => {
  if (mode === 'none') return;
  const path = id ? docPath(id) : '/';
  if (window.location.pathname === path && !window.location.search) return;
  if (mode === 'replace') window.history.replaceState({}, '', path);
  else window.history.pushState({}, '', path);
};
const coverStyle = (cover: string): CSSProperties => {
  if (cover.startsWith('preset:')) {
    const p = COVER_PRESETS.find((x) => x.id === cover.slice(7));
    return p ? { background: p.css } : { background: 'linear-gradient(135deg, #d9d9d9, #f0f0f0)' };
  }
  return { backgroundImage: `url(${cover})`, backgroundSize: 'cover', backgroundPosition: 'center' };
};
const docToMeta = (d: Doc, preview = ''): DocMeta => ({
  id: d.id, title: d.title, icon: d.icon, cover: d.cover, spaceId: d.spaceId, folderId: d.folderId,
  isStarred: d.isStarred, pinned: d.pinned, tags: d.tags, createdAt: d.createdAt, updatedAt: d.updatedAt, preview,
});

function LoginScreen({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!password || busy) return;
    setBusy(true); setErr('');
    try { await api('/api/login', { method: 'POST', body: { password } }); onSuccess(); }
    catch (e: any) { setErr(e?.message || '登录失败'); }
    finally { setBusy(false); }
  };
  return (
    <div className='login-page'>
      <form className='login-card' onSubmit={submit}>
        <div className='login-logo'><Feather size={26} /></div>
        <h1>Craft Web</h1>
        <p className='login-sub'>自托管笔记 · 数据在你自己的服务器上</p>
        <label className='login-label' htmlFor='password'>访问密码</label>
        <input id='password' className='login-input' type='password' autoFocus value={password} onChange={(e) => setPassword(e.target.value)} placeholder='输入 .env 中设置的 APP_PASSWORD' />
        {err ? <div className='login-error'><AlertCircle size={14} /> {err}</div> : null}
        <button className='login-btn' type='submit' disabled={busy || !password}>{busy ? <Loader2 size={16} className='spin' /> : null} 进入</button>
        <div className='login-foot'>单用户模式 · 登录状态保留 30 天</div>
      </form>
    </div>
  );
}

function TemplateModal({ templates, loading, usingId, onClose, onUse }: {
  templates: TemplateInfo[]; loading: boolean; usingId: string | null; onClose: () => void; onUse: (t: TemplateInfo) => void;
}) {
  const [cat, setCat] = useState('全部');
  const cats = useMemo(() => ['全部', ...Array.from(new Set(templates.map((t) => t.category))).sort()], [templates]);
  const shown = cat === '全部' ? templates : templates.filter((t) => t.category === cat);
  return (
    <div className='modal-backdrop' onClick={onClose}>
      <div className='modal' onClick={(e) => e.stopPropagation()}>
        <div className='modal-head'>
          <div><h2>模板中心</h2><p>{templates.length ? `内置 ${templates.length} 个官方 Craft 模板，点击「使用」即刻创建文档` : '加载中…'}</p></div>
          <button className='icon-btn' onClick={onClose}><X size={18} /></button>
        </div>
        {loading ? <div className='modal-loading'><Loader2 className='spin' size={18} /> 正在加载模板…</div> : (
          <>
            <div className='cat-row'>{cats.map((c) => <button key={c} className={'cat-pill' + (c === cat ? ' active' : '')} onClick={() => setCat(c)}>{c}</button>)}</div>
            <div className='tpl-grid'>
              {shown.map((t) => (
                <div key={t.id} className='tpl-card'>
                  <div className='tpl-icon'>{t.icon}</div>
                  <div className='tpl-info'><div className='tpl-name'>{t.name}</div><div className='tpl-meta'>{t.category} · {t.blockCount} 块</div></div>
                  <button className='tpl-use' disabled={usingId !== null} onClick={() => onUse(t)}>{usingId === t.id ? <Loader2 size={14} className='spin' /> : '使用'}</button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [themePref, setThemePref] = useState<'dark' | 'light' | 'system'>(() => {
    try { const v = localStorage.getItem('cw-theme'); return v === 'light' || v === 'dark' || v === 'system' ? v : 'dark'; } catch { return 'dark'; }
  });
  const [systemDark, setSystemDark] = useState<boolean>(() => {
    try { return window.matchMedia('(prefers-color-scheme: dark)').matches; } catch { return true; }
  });
  useEffect(() => {
    let mq: MediaQueryList;
    try { mq = window.matchMedia('(prefers-color-scheme: dark)'); } catch { return; }
    const onChange = () => setSystemDark(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const theme: 'dark' | 'light' = themePref === 'system' ? (systemDark ? 'dark' : 'light') : themePref;
  useEffect(() => { document.documentElement.dataset.theme = theme; try { localStorage.setItem('cw-theme', themePref); } catch { /* ignore */ } }, [theme, themePref]);
  const [auth, setAuth] = useState<'checking' | 'authed' | 'guest'>('checking');
  const [docs, setDocs] = useState<DocMeta[]>([]);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>(() => {
    try { const v = JSON.parse(localStorage.getItem('cw-open-folders') || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
  });
  useEffect(() => { try { localStorage.setItem('cw-open-folders', JSON.stringify(openFolders)); } catch { /* ignore */ } }, [openFolders]);
  const [folderIconId, setFolderIconId] = useState<string | null>(null);
  const [spaceId, setSpaceId] = useState('');
  const [viewFilter, setViewFilter] = useState<ViewFilter>({ kind: 'all' });
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState<(DocMeta & { snippet?: string })[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickResults, setQuickResults] = useState<(DocMeta & { snippet?: string })[]>([]);
  const [quickIndex, setQuickIndex] = useState(0);
  const [quickBusy, setQuickBusy] = useState(false);
  const [templates, setTemplates] = useState<TemplateInfo[]>([]);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashDocs, setTrashDocs] = useState<(DocMeta & { deletedAt: number })[]>([]);
  const [trashBusy, setTrashBusy] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<VersionInfo[]>([]);
  const [versionsBusy, setVersionsBusy] = useState(false);
  const [backupsOpen, setBackupsOpen] = useState(false);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [backupsBusy, setBackupsBusy] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const skipEditorFlushRef = useRef(false);
  const [usingTemplateId, setUsingTemplateId] = useState<string | null>(null);
  const [spaceMenuOpen, setSpaceMenuOpen] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [coverMenuOpen, setCoverMenuOpen] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [doc, setDoc] = useState<Doc | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [status, setStatus] = useState<SaveState>('idle');
  const [toast, setToast] = useState<Toast | null>(null);
  const [importing, setImporting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('format');
  const [insertQuery, setInsertQuery] = useState('');
  const [tocOpen, setTocOpen] = useState<boolean>(() => { try { return localStorage.getItem('cw-sidebar-mode') === 'toc'; } catch { return false; } });
  const [tocAttachTab, setTocAttachTab] = useState<'media' | 'links' | 'files'>('media');
  const [tocTab, setTocTab] = useState<'outline' | 'search' | 'attachments'>('outline');
  const [tocActiveId, setTocActiveId] = useState('');
  const [tocQuery, setTocQuery] = useState('');
  const [inlineMathOpen, setInlineMathOpen] = useState(false);
  const [inlineMathDraft, setInlineMathDraft] = useState('E = mc^2');
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [tableHover, setTableHover] = useState({ rows: 2, cols: 3 });
  const [blockLayout, setBlockLayout] = useState<'small' | 'mid' | 'large'>('mid');
  const [activeStyles, setActiveStyles] = useState<Record<string, any>>({});
  const [activeBlockType, setActiveBlockType] = useState('paragraph');
  const [activeAlign, setActiveAlign] = useState('left');
  const [activeBlockBg, setActiveBlockBg] = useState('default');
  const [activeBlockTextColor, setActiveBlockTextColor] = useState('default');
  const [infoTab, setInfoTab] = useState<'info' | 'actions'>('info');
  const [showStylePresets, setShowStylePresets] = useState(false);
  const [showCustomStyle, setShowCustomStyle] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [styleColorMenu, setStyleColorMenu] = useState<string | null>(null);
  const [selCapsule, setSelCapsule] = useState<{ quote: string; blockId?: string; tableMerge?: boolean } | null>(null);
  const [commentComposer, setCommentComposer] = useState<{ quote: string; blockId?: string } | null>(null);
  const [commentText, setCommentText] = useState('');
  const [reactionFor, setReactionFor] = useState<{ quote: string; blockId?: string } | null>(null);
  const [capsuleMoreOpen, setCapsuleMoreOpen] = useState(false);
  const [backlinks, setBacklinks] = useState<DocMeta[]>([]);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const editorRef = useRef<any>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const coverFileRef = useRef<HTMLInputElement>(null);
  const restoreFileRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    setToast({ msg, kind });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);

  const handleError = useCallback((e: any) => {
    if (e instanceof ApiError && e.status === 401) { setAuth('guest'); setDoc(null); setActiveId(null); return; }
    showToast(e?.message || '操作失败', 'err');
  }, [showToast]);

  const clearDoc = useCallback(() => { setDoc(null); setActiveId(null); setStatus('idle'); setSelCapsule(null); setCapsuleMoreOpen(false); setCommentComposer(null); setReactionFor(null); setCommentText(''); setIconPickerOpen(false); setCoverMenuOpen(false); setMenuOpen(false); setInspectorOpen(false); setLinkPickerOpen(false); setVersionsOpen(false); }, []);

  const goHome = useCallback(() => { setTablePickerOpen(false); clearDoc(); syncDocRoute(null, 'push'); }, [clearDoc]);

  useEffect(() => {
    if (window.location.pathname !== '/' && !docIdFromPath()) window.history.replaceState({}, '', '/');
  }, []);

  const openSeq = useRef(0);
  const openDoc = useCallback(async (id: string, opts?: { route?: 'push' | 'replace' | 'none' }) => {
    const seq = ++openSeq.current;
    setMenuOpen(false); setLoadingDoc(true);
    try {
      const d = await api<Doc>(`/api/documents/${id}`);
      if (seq !== openSeq.current) return;
      setDoc(d); setActiveId(id); setStatus('idle');
      setSpaceId((cur) => (d.spaceId && d.spaceId !== cur ? d.spaceId : cur));
      syncDocRoute(id, opts?.route ?? 'push');
    } catch (e) {
      if (seq !== openSeq.current) return;
      if (e instanceof ApiError && e.status === 404) {
        showToast('文档不存在或已被删除', 'err');
        clearDoc(); syncDocRoute(null, 'replace');
      } else handleError(e);
    } finally { if (seq === openSeq.current) setLoadingDoc(false); }
  }, [handleError, clearDoc, showToast]);

  const openDocRef = useRef(openDoc);
  openDocRef.current = openDoc;

  useEffect(() => {
    const onPop = () => {
      const id = docIdFromPath();
      if (id) void openDocRef.current(id, { route: 'none' });
      else { openSeq.current++; clearDoc(); }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [clearDoc]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try { const me = await api<{ authenticated: boolean }>('/api/me'); if (alive) setAuth(me.authenticated ? 'authed' : 'guest'); }
      catch { if (alive) setAuth('guest'); }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (auth !== 'authed') return;
    let alive = true;
    (async () => {
      try {
        const [sp, fl, ds] = await Promise.all([api<Space[]>('/api/spaces'), api<Folder[]>('/api/folders'), api<DocMeta[]>('/api/documents')]);
        if (!alive) return;
        setSpaces(sp); setFolders(fl); setDocs(ds);
        setSpaceId(sp[0]?.id || '');
        const initialId = docIdFromPath();
        if (initialId) void openDocRef.current(initialId, { route: 'none' });
      } catch (e) { handleError(e); }
    })();
    return () => { alive = false; };
  }, [auth, handleError]);

  const refreshDocs = useCallback(async () => {
    try { setDocs(await api<DocMeta[]>('/api/documents')); } catch (e) { handleError(e); }
  }, [handleError]);

  const saveBlocks = useCallback(async (id: string, blocks: any[]) => {
    try {
      const res = await api<{ updatedAt: number; parentsChanged?: number }>(`/api/documents/${id}`, { method: 'PUT', body: { blocks } });
      setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, updatedAt: res.updatedAt } : d)));
      if (res.parentsChanged) void refreshDocs();
    } catch (e) { handleError(e); throw e; }
  }, [handleError, refreshDocs]);
  const handleReady = useCallback((ed: any) => { editorRef.current = ed; setEditorReady(Boolean(ed)); }, []);
  const handleStatus = useCallback((s: SaveState) => setStatus(s), []);
  const syncActiveFromEditor = useCallback(() => {
    const ed = editorRef.current;
    if (!ed) return;
    try {
      setActiveStyles((ed.getActiveStyles?.() || {}) as Record<string, any>);
      const block = ed.getTextCursorPosition().block;
      setActiveBlockType(block?.type || 'paragraph');
      const layout = block?.props?.layout;
      setBlockLayout(layout === 'small' || layout === 'large' ? layout : 'mid');
      setActiveAlign(block?.props?.textAlignment || 'left');
      setActiveBlockBg(block?.props?.backgroundColor || 'default');
      setActiveBlockTextColor(block?.props?.textColor || 'default');
    } catch { /* selection is outside the editor */ }
  }, []);
  const openInspector = useCallback((tab: InspectorTab) => {
    setInspectorOpen(true); setInspectorTab(tab); setMenuOpen(false); setCoverMenuOpen(false);
  }, []);
  const toggleInspector = useCallback((tab: InspectorTab) => {
    setInspectorOpen((open) => { if (open && inspectorTab === tab) return false; return true; });
    setInspectorTab(tab); setMenuOpen(false); setCoverMenuOpen(false);
  }, [inspectorTab]);
  const clearInlineFormatting = () => {
    const ed = editorRef.current;
    if (!ed) { showToast('编辑器尚未就绪', 'err'); return; }
    try {
      ed.removeStyles({ bold: true, italic: true, underline: true, strike: true, code: true } as any);
      syncActiveFromEditor();
    } catch { showToast('请先选中文字', 'err'); }
  };
  const toggleInline = useCallback((style: string) => {
    const ed = editorRef.current;
    if (!ed) { showToast('编辑器尚未就绪', 'err'); return; }
    try { ed.toggleStyles({ [style]: true }); } catch { showToast('请先选中文字', 'err'); }
    syncActiveFromEditor();
  }, [showToast, syncActiveFromEditor]);
  const indentCurrent = useCallback((nest: boolean) => {
    const ed = editorRef.current;
    if (!ed) { showToast('编辑器尚未就绪', 'err'); return; }
    try { if (nest) ed.nestBlock(); else ed.unnestBlock(); } catch { showToast('无法调整缩进', 'err'); }
    syncActiveFromEditor();
  }, [showToast, syncActiveFromEditor]);
  const setInlineTextColor = useCallback((value: string) => {
    const ed = editorRef.current;
    if (!ed) { showToast('编辑器尚未就绪', 'err'); return; }
    try {
      const sel = (ed as any).proseMirrorView?.state?.selection;
      if (sel && sel.from !== sel.to) ed.addStyles({ textColor: value });
      else updateCurrentBlock((e2, block) => e2.updateBlock(block, { props: { ...block.props, textColor: value } }));
      syncActiveFromEditor();
    } catch { showToast('当前块不支持该设置', 'err'); }
  }, [showToast, syncActiveFromEditor]);
  const openDocFromBlock = useCallback((id: string) => { setSearch(''); void openDoc(id); }, [openDoc]);
  const jumpToTocBlock = useCallback((id: string) => {
    setTocActiveId(id);
    try {
      const ed = editorRef.current as any;
      ed?.setTextCursorPosition?.(id, 'start');
    } catch { /* ignore */ }
    try {
      const el = document.querySelector('.editor-host .bn-block-outer[data-id="' + (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id) + '"]') as HTMLElement | null;
      el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch { /* ignore */ }
  }, []);
  const jumpToDocTop = useCallback(() => {
    setTocActiveId('');
    try { const s = document.querySelector('.editor-scroll') as HTMLElement | null; s?.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* ignore */ }
  }, []);
  const insertPartial = useCallback((block: any) => {
    const ed = editorRef.current;
    if (!ed) { showToast('编辑器尚未就绪', 'err'); return; }
    try {
      let ref: any = null;
      try { ref = ed.getTextCursorPosition().block; } catch { ref = null; }
      if (!ref) { const bs = ed.document || []; ref = bs[bs.length - 1]; }
      const inserted = ref ? ed.insertBlocks([block], ref, 'after') : ed.insertBlocks([block]);
      try { if (inserted && inserted[0]) ed.setTextCursorPosition(inserted[0], 'end'); } catch { /* ignore */ }
      showToast('已插入块');
    } catch (e) { handleError(e); }
  }, [showToast, handleError]);
  const pickAndInsertFile = useCallback((kind: 'image' | 'file') => {
    const ed = editorRef.current;
    if (!ed) { showToast('编辑器尚未就绪', 'err'); return; }
    const input = document.createElement('input');
    input.type = 'file';
    if (kind === 'image') input.accept = 'image/*';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const url = await ed.uploadFile(file);
        if (typeof url !== 'string') throw new Error('上传失败');
        insertPartial(kind === 'image'
          ? { type: 'image', props: { url, name: file.name, caption: '' } }
          : { type: 'file', props: { url, name: file.name, caption: '' } });
      } catch (e) { handleError(e); }
    };
    input.click();
  }, [insertPartial, handleError, showToast]);
  const runInsert = useCallback((action: string, note?: string) => {
    try {
      switch (action) {
        case 'callout': insertPartial({ type: 'callout', props: { icon: '💡', tone: 'yellow' } }); break;
        case 'math': insertPartial({ type: 'math', content: 'E = mc^2' }); break;
        case 'inlineMath': setInlineMathDraft('E = mc^2'); setInlineMathOpen(true); break;
        case 'mermaid': insertPartial({ type: 'mermaid', content: 'graph TD\n  A[开始] --> B[完成]' }); break;
        case 'bookmark': insertPartial({ type: 'bookmark', props: { url: '' } }); break;
        case 'pageLink': setLinkPickerOpen(true); break;
        case 'image': pickAndInsertFile('image'); break;
        case 'file': pickAndInsertFile('file'); break;
        case 'code': insertPartial({ type: 'codeBlock' }); break;
        case 'pagebreak': insertPartial({ type: 'pageBreak' }); break;
        case 'caption': insertPartial({ type: 'caption' }); break;
        case 'table': setTablePickerOpen(true); break;
        case 'divider': insertPartial({ type: 'divider' }); break;
        case 'divider-xl': insertPartial({ type: 'divider', props: { cwLine: 'xl' } }); break;
        case 'divider-l': insertPartial({ type: 'divider', props: { cwLine: 'l' } }); break;
        case 'divider-regular': insertPartial({ type: 'divider', props: { cwLine: 'regular' } }); break;
        case 'divider-heading': insertPartial({ type: 'divider', props: { cwLine: 'heading' } }); break;
        case 'h1': insertPartial({ type: 'heading', props: { level: 1 } }); break;
        case 'h2': insertPartial({ type: 'heading', props: { level: 2 } }); break;
        case 'h3': insertPartial({ type: 'heading', props: { level: 3 } }); break;
        case 'st': insertPartial({ type: 'heading', props: { level: 4 } }); break;
        case 'paragraph': insertPartial({ type: 'paragraph' }); break;
        case 'bullet': insertPartial({ type: 'bulletListItem' }); break;
        case 'numbered': insertPartial({ type: 'numberedListItem' }); break;
        case 'todo': insertPartial({ type: 'checkListItem' }); break;
        case 'toggle': insertPartial({ type: 'toggleListItem' }); break;
        default: showToast(note || '该功能尚未实现'); break;
      }
    } catch (e) { handleError(e); }
  }, [insertPartial, handleError, pickAndInsertFile]);
  const insertInlineMath = useCallback(() => {
    const ed = editorRef.current as any;
    if (!ed) { showToast('编辑器尚未就绪', 'err'); return; }
    const latex = inlineMathDraft.trim() || 'E = mc^2';
    try {
      ed.insertInlineContent([{ type: 'mathInline', props: { latex } }], { updateSelection: true });
      setInlineMathOpen(false);
      showToast('已插入行内公式');
    } catch (e) { handleError(e); }
  }, [inlineMathDraft, handleError, showToast]);
  const mergeSelectedTableCells = () => {
    const ed = editorRef.current as any;
    if (!ed) return;
    try {
      const ext = ed.getExtension?.('table-behavior');
      if (ext?.mergeCells?.()) { setSelCapsule(null); setCapsuleMoreOpen(false); }
    } catch { /* ignore */ }
  };

  useEffect(() => {
    const id = doc?.id;
    if (!id) { setBacklinks([]); return; }
    let alive = true;
    api<DocMeta[]>(`/api/documents/${id}/backlinks`).then((r) => { if (alive) setBacklinks(r); }).catch(() => {});
    return () => { alive = false; };
  }, [doc?.id]);

  useEffect(() => {
    const q = search.trim();
    if (!q) { setSearchResults(null); setSearching(false); return; }
    setSearching(true);
    const t = window.setTimeout(async () => {
      try { const res = await api<(DocMeta & { snippet?: string })[]>(`/api/search?q=${encodeURIComponent(q)}`); setSearchResults(res); }
      catch (e) { handleError(e); } finally { setSearching(false); }
    }, 250);
    return () => window.clearTimeout(t);
  }, [search, handleError]);

  const currentSpace = spaces.find((s) => s.id === spaceId) || null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickQuery('');
        setQuickResults([]);
        setQuickIndex(0);
        setQuickOpen((v) => !v);
      }
      if (e.key === 'Escape') {
        setSpaceMenuOpen(false);
        setIconPickerOpen(false);
        setFolderIconId(null);
      }
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (spaceMenuOpen && !t.closest('.space-switch-wrap')) setSpaceMenuOpen(false);
      if (iconPickerOpen && !t.closest('.icon-picker-wrap') && !t.closest('.info-row') && !t.closest('.emoji-pop')) setIconPickerOpen(false);
      if (folderIconId && !t.closest('.folder-icon-pop') && !t.closest('button[title="更改图标"]')) setFolderIconId(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onDown); };
  }, [spaceMenuOpen, iconPickerOpen, folderIconId]);

  useEffect(() => {
    if (!quickOpen) return;
    const q = quickQuery.trim();
    if (!q) { setQuickResults([]); setQuickBusy(false); setQuickIndex(0); return; }
    setQuickBusy(true);
    const t = window.setTimeout(async () => {
      try {
        const res = await api<(DocMeta & { snippet?: string })[]>('/api/search?q=' + encodeURIComponent(q));
        setQuickResults(res);
        setQuickIndex(0);
      } catch (e) { handleError(e); } finally { setQuickBusy(false); }
    }, 160);
    return () => window.clearTimeout(t);
  }, [quickOpen, quickQuery, handleError]);

  const filteredDocs = useMemo(() => {
    // Craft embeds pageCard child pages inside their parent; only top-level documents belong in galleries.
    if (searchResults) return searchResults.filter((d) => !d.parentId);
    const topDocs = docs.filter((d) => !d.parentId);
    const inSpace = topDocs.filter((d) => d.spaceId === spaceId);
    if (viewFilter.kind === 'all') return inSpace;
    if (viewFilter.kind === 'starred') return topDocs.filter((d) => d.isStarred);
    if (viewFilter.kind === 'tag') return topDocs.filter((d) => (d.tags || []).includes(viewFilter.tag));
    return inSpace.filter((d) => d.folderId === viewFilter.id);
  }, [docs, spaceId, viewFilter, searchResults]);

  const viewTitle = viewFilter.kind === 'all' ? '所有文档'
    : viewFilter.kind === 'starred' ? '收藏'
    : viewFilter.kind === 'tag' ? `#${viewFilter.tag}`
    : viewFilter.kind === 'folder' ? (viewFilter.id ? (folders.find((f) => f.id === viewFilter.id)?.name || '文件夹') : '未分类')
    : '所有文档';
  const starredDocs = docs.filter((d) => !d.parentId && d.spaceId === spaceId && d.isStarred);
  const rootDocs = docs.filter((d) => !d.parentId && d.spaceId === spaceId && !d.folderId);
  const rootOpen = !!openFolders[''];
  const folderCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of docs) {
      if (d.parentId || d.spaceId !== spaceId) continue;
      const key = d.folderId || '';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  }, [docs, spaceId]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const d of docs) for (const t of d.tags || []) set.add(t);
    return [...set].sort((a, b) => a.localeCompare(b, 'zh'));
  }, [docs]);
  const mentionDocs = useMemo(() => docs.map((d) => ({ id: d.id, title: d.title || '未命名文档', icon: d.icon || '' })), [docs]);
  const parentChain = useMemo(() => {
    if (!doc) return [] as DocMeta[];
    const out: DocMeta[] = [];
    const seen = new Set<string>([doc.id]);
    let pid = doc.parentId || docs.find((d) => d.id === doc.id)?.parentId || '';
    while (pid && !seen.has(pid) && out.length < 8) {
      const meta = docs.find((d) => d.id === pid);
      if (!meta) break;
      out.unshift(meta); seen.add(pid); pid = meta.parentId || '';
    }
    return out;
  }, [doc, docs]);
  const parentDoc = parentChain.length ? parentChain[parentChain.length - 1] : null;

  const openFromList = (m: DocMeta) => {
    if (m.spaceId && m.spaceId !== spaceId) setSpaceId(m.spaceId);
    if (search.trim()) setSearch('');
    void openDoc(m.id);
  };

  const createDoc = useCallback(async () => {
    try {
      const folderId = viewFilter.kind === 'folder' ? viewFilter.id : '';
      const d = await api<Doc>('/api/documents', { method: 'POST', body: { spaceId, folderId } });
      setDocs((prev) => [docToMeta(d), ...prev]);
      setDoc(d); setActiveId(d.id); setStatus('idle');
      syncDocRoute(d.id, 'push');
      if (viewFilter.kind === 'starred' || viewFilter.kind === 'tag') setViewFilter({ kind: 'all' });
    } catch (e) { handleError(e); }
  }, [handleError, spaceId, viewFilter]);

  const patchDoc = useCallback(async (id: string, patch: Record<string, any>) => {
    setDoc((cur) => (cur && cur.id === id ? { ...cur, ...patch } : cur));
    setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
    try { await api(`/api/documents/${id}`, { method: 'PUT', body: patch }); }
    catch (e) { handleError(e); }
  }, [handleError]);

  const addAnnotation = (annotation: Omit<Annotation, 'id' | 'createdAt'>) => {
    if (!doc) return;
    const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : 'a-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const item: Annotation = { ...annotation, id: uuid, createdAt: Date.now() };
    void patchDoc(doc.id, { annotations: [...(doc.annotations || []), item] });
  };
  const removeAnnotation = (id: string) => {
    if (!doc) return;
    void patchDoc(doc.id, { annotations: (doc.annotations || []).filter((a) => a.id !== id) });
  };
  const openCommentComposer = () => {
    if (!selCapsule) return;
    setCommentComposer({ quote: selCapsule.quote, blockId: selCapsule.blockId });
    setCommentText(''); setReactionFor(null); setSelCapsule(null); setCapsuleMoreOpen(false);
  };
  const openReactionPicker = () => {
    if (!selCapsule) return;
    setReactionFor({ quote: selCapsule.quote, blockId: selCapsule.blockId });
    setCommentComposer(null); setSelCapsule(null); setCapsuleMoreOpen(false);
  };
  const submitComment = () => {
    const text = commentText.trim();
    if (!commentComposer || !text) return;
    addAnnotation({ kind: 'comment', quote: commentComposer.quote, blockId: commentComposer.blockId, text });
    setCommentComposer(null); setCommentText(''); setInspectorOpen(true); setInspectorTab('comments');
    showToast('已添加评论');
  };
  const addReaction = (emoji: string) => {
    if (!reactionFor) return;
    addAnnotation({ kind: 'reaction', quote: reactionFor.quote, blockId: reactionFor.blockId, emoji });
    setReactionFor(null); showToast('已添加回应');
  };
  const changeTitle = (value: string) => {
    if (!doc) return;
    setDoc((cur) => (cur ? { ...cur, title: value } : cur));
    setDocs((prev) => prev.map((d) => (d.id === doc.id ? { ...d, title: value } : d)));
  };
  const commitTitle = async (value: string) => {
    if (!doc) return;
    const title = value.trim() || '未命名文档';
    setDoc((cur) => (cur && cur.id === doc.id ? { ...cur, title } : cur));
    setDocs((prev) => prev.map((d) => (d.id === doc.id ? { ...d, title } : d)));
    try { await api(`/api/documents/${doc.id}`, { method: 'PUT', body: { title } }); } catch (e) { handleError(e); }
  };
  const applyPageStyle = (patch: Record<string, string>) => {
    if (!doc) return;
    const next: Record<string, string> = { ...(doc.pageStyle || {}), ...patch };
    for (const k of Object.keys(next)) if (!next[k]) delete next[k];
    void patchDoc(doc.id, { pageStyle: next });
  };
  const updateCurrentBlock = (fn: (ed: any, block: any) => void) => {
    const ed = editorRef.current;
    if (!ed) { showToast('编辑器尚未就绪', 'err'); return; }
    let block: any = null;
    try { block = ed.getTextCursorPosition().block; } catch { block = null; }
    if (!block) { showToast('请先把光标放进一个块中', 'err'); return; }
    try { fn(ed, block); syncActiveFromEditor(); } catch (e: any) { showToast('当前块不支持该设置', 'err'); }
  };
  const setBlockType = (type: string, props: Record<string, any> = {}) => updateCurrentBlock((ed, block) => ed.updateBlock(block, { type, props: { ...block.props, ...props } }));
  const setBlockProp = (patch: Record<string, any>) => updateCurrentBlock((ed, block) => ed.updateBlock(block, { props: { ...block.props, ...patch } }));
  const applyBlockLayout = (kind: 'small' | 'mid' | 'large') => {
    const ed = editorRef.current;
    if (!ed) { showToast('编辑器尚未就绪', 'err'); return; }
    let block: any = null;
    try { block = ed.getTextCursorPosition().block; } catch { block = null; }
    if (!block) { showToast('请先把光标放进一个块中', 'err'); return; }
    try { ed.updateBlock(block, { props: { ...block.props, layout: kind } }); }
    catch { showToast('当前块不支持布局设置', 'err'); return; }
    setBlockLayout(kind);
    syncActiveFromEditor();
    showToast(kind === 'small' ? '已应用小布局' : kind === 'large' ? '已应用大布局' : '已恢复常规布局');
  };
  const copyDoc = async () => {
    if (!doc) return;
    try {
      const d = await api<Doc>(`/api/documents/${doc.id}/duplicate`, { method: 'POST' });
      await refreshDocs(); setDoc(d); setActiveId(d.id); setStatus('idle'); setInspectorOpen(false); syncDocRoute(d.id, 'push'); showToast('已复制为新文档');
    } catch (e) { handleError(e); }
  };

  const deleteDoc = async () => {
    if (!doc) return;
    const childCount = docs.filter((d) => d.parentId === doc.id).length;
    if (!window.confirm(`将「${doc.title || '未命名文档'}」移入回收站？${childCount ? `其下 ${childCount} 篇子文档将一并移入。` : ''}可在回收站恢复。`)) return;
    try {
      await api(`/api/documents/${doc.id}`, { method: 'DELETE' });
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
      goHome();
      await refreshDocs();
    } catch (e) { handleError(e); }
  };

  const openTrash = async () => {
    setTrashOpen(true); setTrashBusy(true);
    try { setTrashDocs(await api('/api/trash')); }
    catch (e) { handleError(e); }
    finally { setTrashBusy(false); }
  };
  const restoreFromTrash = async (id: string) => {
    setTrashBusy(true);
    try {
      await api(`/api/trash/${id}/restore`, { method: 'POST' });
      setTrashDocs(await api('/api/trash'));
      await refreshDocs();
      showToast('已从回收站恢复');
    } catch (e) { handleError(e); } finally { setTrashBusy(false); }
  };

  const openBackups = async () => {
    setBackupsOpen(true); setBackupsBusy(true);
    try { setBackups(await api<BackupInfo[]>('/api/backups')); }
    catch (e) { handleError(e); } finally { setBackupsBusy(false); }
  };
  const createBackup = async () => {
    setBackupsBusy(true);
    try {
      await api('/api/backups', { method: 'POST' });
      setBackups(await api<BackupInfo[]>('/api/backups'));
      showToast('已创建备份');
    } catch (e) { handleError(e); } finally { setBackupsBusy(false); }
  };

  const restoreFromFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!window.confirm('从文件恢复会覆盖当前全部文档、文件夹与版本历史。恢复前会自动备份当前数据，确定继续？')) return;
    setBackupsBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api<{ safetyBackup: string; documents: number }>('/api/backups/restore-upload', { form: fd });
      showToast(`已恢复 ${res.documents} 篇文档，恢复前数据已备份为 ${res.safetyBackup}`);
      window.setTimeout(() => window.location.assign('/'), 600);
    } catch (err) { handleError(err); } finally { setBackupsBusy(false); }
  };
  const restoreBackup = async (name: string) => {
    if (!window.confirm('恢复此备份会覆盖当前全部文档、文件夹与版本历史。恢复前会自动备份当前数据，确定继续？')) return;
    setBackupsBusy(true);
    try {
      const res = await api<{ safetyBackup: string; documents: number }>('/api/backups/' + encodeURIComponent(name) + '/restore', { method: 'POST' });
      showToast(`已恢复 ${res.documents} 篇文档，恢复前数据已备份为 ${res.safetyBackup}`);
      window.setTimeout(() => window.location.assign('/'), 600);
    } catch (err) { handleError(err); } finally { setBackupsBusy(false); }
  };

  const deleteForever = async (m: DocMeta) => {
    if (!window.confirm(`永久删除「${m.title || '未命名文档'}」？其子文档与版本历史将一并删除，无法恢复。`)) return;
    setTrashBusy(true);
    try {
      await api(`/api/trash/${m.id}`, { method: 'DELETE' });
      setTrashDocs(await api('/api/trash'));
      showToast('已永久删除');
    } catch (e) { handleError(e); } finally { setTrashBusy(false); }
  };

  const refreshVersions = async (id: string) => {
    try { setVersions(await api<VersionInfo[]>(`/api/documents/${id}/versions`)); }
    catch (e) { handleError(e); }
  };
  const openVersions = async () => {
    if (!doc) return;
    setVersionsOpen(true); setVersionsBusy(true);
    try { await refreshVersions(doc.id); }
    finally { setVersionsBusy(false); }
  };
  const createVersion = async () => {
    if (!doc) return;
    setVersionsBusy(true);
    try {
      await api(`/api/documents/${doc.id}/versions`, { method: 'POST' });
      await refreshVersions(doc.id);
      showToast('已创建快照');
    } catch (e) { handleError(e); } finally { setVersionsBusy(false); }
  };
  const restoreVersion = async (v: VersionInfo) => {
    if (!doc) return;
    if (!window.confirm(`恢复到 ${new Date(v.createdAt).toLocaleString('zh-CN')} 的快照？当前内容会先保存为「恢复前备份」。`)) return;
    setVersionsBusy(true);
    try {
      await api(`/api/documents/${doc.id}/versions/${v.id}/restore`, { method: 'POST' });
      skipEditorFlushRef.current = true;
      await openDoc(doc.id, { route: 'none' });
      setEditorEpoch((n) => n + 1);
      await refreshDocs();
      showToast('已恢复版本');
      setVersionsOpen(false);
    } catch (e) { skipEditorFlushRef.current = false; handleError(e); } finally { setVersionsBusy(false); }
  };

  const addTag = async () => {
    if (!doc) return;
    const t = tagInput.trim().replace(/^#/, '');
    setTagInput('');
    if (!t) return;
    if (doc.tags.includes(t)) { showToast('标签已存在'); return; }
    await patchDoc(doc.id, { tags: [...doc.tags, t] });
  };
  const removeTag = async (t: string) => {
    if (!doc) return;
    await patchDoc(doc.id, { tags: doc.tags.filter((x) => x !== t) });
  };

  const chooseIcon = async (icon: string) => { if (!doc) return; setIconPickerOpen(false); await patchDoc(doc.id, { icon }); };
  const chooseCover = async (cover: string) => { if (!doc) return; setCoverMenuOpen(false); await patchDoc(doc.id, { cover }); };
  const onCoverFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f || !doc) return;
    try {
      const fd = new FormData(); fd.append('file', f);
      const r = await api<{ url: string }>('/api/uploads', { form: fd });
      await patchDoc(doc.id, { cover: r.url }); setCoverMenuOpen(false); showToast('封面已更新');
    } catch (err) { handleError(err); }
  };

  const createSpace = async () => {
    const name = window.prompt('新建空间名称');
    if (!name || !name.trim()) return;
    try {
      const sp = await api<Space>('/api/spaces', { method: 'POST', body: { name: name.trim() } });
      setSpaces((prev) => [...prev, sp]); setSpaceId(sp.id); setViewFilter({ kind: 'all' }); setSearch(''); setSpaceMenuOpen(false); goHome();
    } catch (e) { handleError(e); }
  };
  const switchSpace = (id: string) => {
    setSpaceId(id); setViewFilter({ kind: 'all' }); setSearch(''); setSpaceMenuOpen(false); goHome();
  };

  const createFolder = async () => {
    const name = window.prompt('新建文件夹名称');
    if (!name || !name.trim()) return;
    try { const f = await api<Folder>('/api/folders', { method: 'POST', body: { name: name.trim(), spaceId, parentId: '' } }); setFolders((prev) => [...prev, f]); }
    catch (e) { handleError(e); }
  };
  const renameFolder = async (f: Folder) => {
    const name = window.prompt('重命名文件夹', f.name);
    if (!name || !name.trim() || name.trim() === f.name) return;
    try { await api(`/api/folders/${f.id}`, { method: 'PUT', body: { name: name.trim() } }); setFolders((prev) => prev.map((x) => (x.id === f.id ? { ...x, name: name.trim() } : x))); }
    catch (e) { handleError(e); }
  };
  const deleteFolder = async (f: Folder) => {
    if (!window.confirm(`删除文件夹「${f.name}」？其中的文档会移到上一级，不会被删除。`)) return;
    try {
      await api(`/api/folders/${f.id}`, { method: 'DELETE' });
      setFolders((prev) => prev.filter((x) => x.id !== f.id));
      if (viewFilter.kind === 'folder' && viewFilter.id === f.id) { setViewFilter({ kind: 'all' }); goHome(); }
      await refreshDocs();
    } catch (e) { handleError(e); }
  };
  const chooseFolderIcon = async (f: Folder, icon: string) => {
    setFolderIconId(null);
    try {
      await api(`/api/folders/${f.id}`, { method: 'PUT', body: { icon } });
      setFolders((prev) => prev.map((x) => (x.id === f.id ? { ...x, icon } : x)));
    } catch (e) { handleError(e); }
  };

  const openFolder = (id: string) => {
    setViewFilter({ kind: 'folder', id }); setSearch('');
    setOpenFolders((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
    goHome();
  };
  const openTag = (tag: string) => { setViewFilter({ kind: 'tag', tag }); setSearch(''); goHome(); };

  const renderFolders = (parentId: string, depth: number): ReactNode[] => {
    const kids = folders.filter((f) => f.spaceId === spaceId && (f.parentId || '') === parentId).sort((a, b) => a.createdAt - b.createdAt);
    const out: ReactNode[] = [];
    for (const f of kids) {
      const active = viewFilter.kind === 'folder' && viewFilter.id === f.id;
      const hasKids = folders.some((x) => x.spaceId === spaceId && (x.parentId || '') === f.id);
      const docsHere = docs.filter((d) => !d.parentId && d.spaceId === spaceId && (d.folderId || '') === f.id);
      const expandable = hasKids || docsHere.length > 0;
      const open = !!openFolders[f.id];
      out.push(
        <div key={f.id} className={'sb-folder-row' + (active ? ' active' : '')} style={{ paddingLeft: 2 + depth * 16 }}>
          <button className='sb-caret' aria-label={open ? '收起文件夹' : '展开文件夹'} aria-expanded={expandable ? open : undefined} disabled={!expandable} onClick={(e) => { e.stopPropagation(); if (expandable) setOpenFolders((prev) => ({ ...prev, [f.id]: !prev[f.id] })); }}>
            <ChevronRight size={14} className={open ? 'open' : ''} />
          </button>
          <button className='sb-folder-main' onClick={() => openFolder(f.id)}>
            {f.icon && f.icon !== '📁' ? <span className='sb-folder-emoji'>{f.icon}</span> : (active ? <FolderOpen size={16} /> : <Folder size={16} />)}
            <span className='sb-folder-name'>{f.name}</span>
          </button>
          <span className='sb-folder-count'>{folderCounts.get(f.id) || 0}</span>
          <span className='sb-folder-actions'>
            <button className='mini-btn' title='更改图标' onClick={(e) => { e.stopPropagation(); setFolderIconId((cur) => (cur === f.id ? null : f.id)); }}><Smile size={12} /></button>
            <button className='mini-btn' title='重命名' onClick={(e) => { e.stopPropagation(); void renameFolder(f); }}><Pencil size={12} /></button>
            <button className='mini-btn' title='删除' onClick={(e) => { e.stopPropagation(); void deleteFolder(f); }}><Trash2 size={12} /></button>
          </span>
        </div>
      );
      if (folderIconId === f.id) {
        out.push(
          <div key={f.id + '-icon'} className='folder-icon-pop' onClick={(e) => e.stopPropagation()}>
            <div className='emoji-grid'>{EMOJIS.map((e) => <button key={e} className='emoji-cell' onClick={() => void chooseFolderIcon(f, e)}>{e}</button>)}</div>
            <button className='emoji-clear' onClick={() => void chooseFolderIcon(f, '📁')}>恢复默认图标</button>
          </div>
        );
      }
      if (open) {
        out.push(...renderFolders(f.id, depth + 1));
        for (const d of docsHere) {
          out.push(
            <button key={'fdoc-' + d.id} className={'sb-doc-row sb-folder-doc' + (doc?.id === d.id ? ' active' : '')} style={{ paddingLeft: 30 + depth * 16 }} onClick={() => openFromList(d)}>
              {d.icon ? <span>{d.icon}</span> : <FileText size={13} />}
              <span>{d.title || '未命名文档'}</span>
            </button>
          );
        }
      }
    }
    return out;
  };

  const openTemplates = useCallback(async () => {
    setTemplateOpen(true);
    if (!templates.length) {
      try { setTemplates(await api<TemplateInfo[]>('/api/templates')); } catch (e) { handleError(e); }
    }
  }, [templates.length, handleError]);

  const useTemplate = async (t: TemplateInfo) => {
    setUsingTemplateId(t.id);
    try {
      const d = await api<Doc>('/api/templates/use', { method: 'POST', body: { id: t.id, spaceId, folderId: viewFilter.kind === 'folder' ? viewFilter.id : '' } });
      setDoc(d); setActiveId(d.id); setStatus('idle'); setTemplateOpen(false); syncDocRoute(d.id, 'push');
      if (viewFilter.kind === 'starred' || viewFilter.kind === 'tag') setViewFilter({ kind: 'all' });
      await refreshDocs(); showToast('已从模板创建文档');
    } catch (e) { handleError(e); } finally { setUsingTemplateId(null); }
  };

  const download = (name: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setMenuOpen(false);
  };
  const exportMarkdown = () => {
    if (!doc) return;
    const ed = editorRef.current; let body = '';
    try { body = ed ? ed.blocksToMarkdownLossy(ed.document) : ''; } catch { body = ''; }
    const title = doc.title || '未命名文档';
    download(`${safeName(title)}.md`, `# ${title}\n\n${body}\n`, 'text/markdown;charset=utf-8');
  };
  const exportJson = () => {
    if (!doc) return;
    const ed = editorRef.current; const blocks = ed ? ed.document : doc.blocks;
    download(`${safeName(doc.title || '未命名文档')}.json`, JSON.stringify({ title: doc.title, blocks }, null, 2), 'application/json');
  };

  const onPickFile = () => fileRef.current?.click();
  const exportHtml = () => {
    if (!doc) return;
    const a = document.createElement('a');
    a.href = '/api/documents/' + encodeURIComponent(doc.id) + '/export/html';
    a.download = `${safeName(doc.title || '未命名文档')}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };


  const writeClipboard = async (text: string): Promise<boolean> => {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall back */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch { return false; }
  };
  const copyShareLink = async () => {
    if (!doc) return;
    const url = window.location.origin + '/doc/' + encodeURIComponent(doc.id);
    const ok = await writeClipboard(url);
    if (!ok) { showToast('复制失败，请手动选择链接复制', 'err'); return; }
    setShareCopied(true);
    window.setTimeout(() => setShareCopied(false), 1600);
  };
  const importZip = async (f: File) => {
    let entries: Record<string, Uint8Array>;
    try { entries = unzipSync(new Uint8Array(await f.arrayBuffer())); } catch { throw new Error('ZIP 解析失败'); }
    const files = Object.entries(entries).filter(([name, data]) => !name.startsWith('__MACOSX/') && !name.endsWith('.DS_Store') && !name.endsWith('/') && data.length >= 0);
    const assetMap = new Map<string, string>();
    for (const [name, data] of files) {
      const lower = name.toLowerCase();
      if (!ASSET_EXTS.some((ext) => lower.endsWith(ext))) continue;
      const file = new File([data as unknown as BlobPart], name.split('/').pop() || 'asset');
      const fd = new FormData(); fd.append('file', file);
      const up = await api<{ url: string }>('/api/uploads', { form: fd });
      assetMap.set(name, up.url);
      const parts = name.split('/');
      for (let i = 1; i < parts.length; i++) {
        const suffix = parts.slice(i).join('/');
        if (!assetMap.has(suffix)) assetMap.set(suffix, up.url);
        if (!assetMap.has(encodeURI(suffix))) assetMap.set(encodeURI(suffix), up.url);
      }
    }
    const mdFiles = files.filter(([name]) => { const n = name.toLowerCase(); return n.endsWith('.md') || n.endsWith('.markdown') || n.endsWith('.txt'); });
    if (!mdFiles.length) throw new Error('ZIP 中没有 Markdown / TextBundle 文件');
    const ed = editorRef.current;
    if (!ed) throw new Error('请先打开或新建一篇文档，再导入 ZIP');
    const keys = [...assetMap.keys()].sort((a, b) => b.length - a.length);
    let created = 0; let lastDoc: Doc | null = null;
    for (const [name, data] of mdFiles) {
      let md = new TextDecoder().decode(data);
      for (const k of keys) { if (md.includes(k)) md = md.split(k).join(assetMap.get(k)!); }
      let title = (name.split('/').pop() || '导入的文档').split('.').slice(0, -1).join('.') || '导入的文档';
      for (const line of md.split('\n')) { const t = line.trim(); if (t.startsWith('# ')) { title = t.slice(2).trim() || title; break; } }
      const blocks = ed.tryParseMarkdownToBlocks(md);
      const d = await api<Doc>('/api/documents', { method: 'POST', body: { title, blocks, spaceId, folderId: viewFilter.kind === 'folder' ? viewFilter.id : '' } });
      created++; lastDoc = d;
    }
    await refreshDocs();
    if (lastDoc) { setDoc(lastDoc); setActiveId(lastDoc.id); setStatus('idle'); syncDocRoute(lastDoc.id, 'push'); }
    showToast(`已导入 ${created} 篇文档`);
  };

  const onImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    setImporting(true);
    try {
      if (f.name.toLowerCase().endsWith('.zip')) { await importZip(f); return; }
      const text = await f.text();
      const base = f.name.split('.').slice(0, -1).join('.') || '导入的文档';
      let newDoc: Doc;
      if (f.name.toLowerCase().endsWith('.json')) {
        let parsed: any;
        try { parsed = JSON.parse(text); } catch { throw new Error('JSON 解析失败'); }
        if (Array.isArray(parsed?.blocks) && !Array.isArray(parsed?.subBlocks)) {
          newDoc = await api<Doc>('/api/documents', { method: 'POST', body: { title: parsed.title || base, blocks: parsed.blocks, spaceId, folderId: viewFilter.kind === 'folder' ? viewFilter.id : '' } });
        } else if (Array.isArray(parsed?.subBlocks) || Array.isArray(parsed?.blocks)) {
          newDoc = await api<Doc>('/api/import/craft', { method: 'POST', body: { document: parsed, spaceId, folderId: viewFilter.kind === 'folder' ? viewFilter.id : '' } });
        } else { throw new Error('无法识别的 JSON 结构'); }
      } else {
        const ed = editorRef.current;
        if (!ed) throw new Error('请先打开或新建一篇文档，再导入 Markdown');
        const blocks = ed.tryParseMarkdownToBlocks(text);
        newDoc = await api<Doc>('/api/documents', { method: 'POST', body: { title: base, blocks, spaceId, folderId: viewFilter.kind === 'folder' ? viewFilter.id : '' } });
      }
      setDoc(newDoc); setActiveId(newDoc.id); setStatus('idle'); syncDocRoute(newDoc.id, 'push');
      await refreshDocs();
      showToast('导入成功');
    } catch (err) { handleError(err); } finally { setImporting(false); }
  };

  const logout = async () => {
    try { await api('/api/logout', { method: 'POST' }); } catch { /* ignore */ }
    setAuth('guest'); setDocs([]); setSpaces([]); setFolders([]); setDoc(null); setActiveId(null); setSearch(''); setSearchResults(null); syncDocRoute(null, 'replace');
  };

  useEffect(() => {
    const close = () => { setMenuOpen(false); setSpaceMenuOpen(false); setIconPickerOpen(false); setCoverMenuOpen(false); };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, []);
  useEffect(() => {
    const onSel = () => {
      const sel = window.getSelection();
      const ed = editorRef.current;
      if (ed && sel) {
        try {
          syncActiveFromEditor();
          const block = ed.getTextCursorPosition().block;
          const layout = block?.props?.layout;
          setBlockLayout(layout === 'small' || layout === 'large' ? layout : 'mid');
        } catch { /* cursor outside editor */ }
      }
      if (!sel || sel.isCollapsed) { setSelCapsule(null); setCapsuleMoreOpen(false); return; }
      const text = sel.toString().trim();
      if (!text) { setSelCapsule(null); return; }
      const node = sel.anchorNode;
      const el = node ? (node.nodeType === 1 ? (node as Element) : node.parentElement) : null;
      if (!el || !el.closest('.editor-host')) { setSelCapsule(null); setCapsuleMoreOpen(false); return; }
      let tableMerge = false;
      try { tableMerge = !!(editorRef.current as any)?.getExtension?.('table-behavior')?.getMergeDirection?.(); } catch { /* ignore */ }
      const blockId = el.closest('.bn-block-outer')?.getAttribute('data-id') || '';
      setSelCapsule({ quote: text.slice(0, 200), blockId, tableMerge });
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, [syncActiveFromEditor]);

  useEffect(() => { try { localStorage.setItem('cw-sidebar-mode', tocOpen ? 'toc' : 'folder'); } catch { /* ignore */ } }, [tocOpen]);
  const tocOutline = useMemo(() => {
    const out: { id: string; level: number; text: string; kind: 'heading' | 'page'; icon: string }[] = [];
    const walk = (arr: any[]) => {
      for (const b of arr || []) {
        if (b?.type === 'heading' && b?.id) out.push({ id: b.id, level: Math.max(1, Math.min(4, Number(b.props?.level) || 1)), text: textOfBlock(b) || '无标题', kind: 'heading', icon: '' });
        else if (b?.type === 'pageLink' && b?.id) out.push({ id: b.id, level: 0, text: String(b.props?.title || '未命名文档'), kind: 'page', icon: String(b.props?.icon || '') });
        if (Array.isArray(b?.children)) walk(b.children);
      }
    };
    walk(doc?.blocks || []);
    return out;
  }, [doc?.blocks]);
  const tocAttachments = useMemo(() => {
    const out: { id: string; kind: string; label: string; url: string; cat: 'media' | 'links' | 'files' }[] = [];
    const walk = (arr: any[]) => {
      for (const b of arr || []) {
        if (['image', 'video', 'file', 'audio'].includes(b?.type) && b?.id) {
          const kind = b.type === 'image' ? '图片' : b.type === 'video' ? '视频' : b.type === 'audio' ? '音频' : '文件';
          out.push({ id: b.id, kind, label: textOfBlock(b) || kind, url: String(b.props?.url || ''), cat: b.type === 'file' ? 'files' : 'media' });
        } else if (b?.type === 'pageLink' && b?.id) {
          out.push({ id: b.id, kind: '页面', label: String(b.props?.title || '未命名文档'), url: '', cat: 'links' });
        }
        if (Array.isArray(b?.children)) walk(b.children);
      }
    };
    walk(doc?.blocks || []);
    return out;
  }, [doc?.blocks]);
  const tocResults = useMemo(() => {
    const q = tocQuery.trim().toLowerCase();
    if (!q) return [] as { id: string; type: string; text: string }[];
    const out: { id: string; type: string; text: string }[] = [];
    const walk = (arr: any[]) => {
      for (const b of arr || []) {
        if (b?.id) {
          const text = textOfBlock(b);
          if (text && text.toLowerCase().includes(q)) out.push({ id: b.id, type: b.type || 'paragraph', text });
        }
        if (Array.isArray(b?.children)) walk(b.children);
      }
    };
    walk(doc?.blocks || []);
    return out.slice(0, 40);
  }, [doc?.blocks, tocQuery]);
  if (auth === 'checking') {
    if (docIdFromPath()) return (
      <div className='app doc-mode'>
        <header className='topbar doc-topbar' aria-hidden='true' />
        <div className='app-body'>
          <aside className='sidebar' />
          <main className='main'><div className='boot'><Loader2 className='spin' size={22} /><span>正在连接…</span></div></main>
        </div>
      </div>
    );
    return (
      <div className='app'>
        <aside className='sidebar' />
        <main className='main'><div className='boot'><Loader2 className='spin' size={22} /><span>正在连接…</span></div></main>
      </div>
    );
  }
  if (auth === 'guest') return <LoginScreen onSuccess={() => setAuth('authed')} />;

  const ps = doc?.pageStyle || {};
  const preset = STYLE_PRESETS.find((p) => p.id === (ps['style-preset'] || ''));
  const pageFont = fontStack(ps['font-family'] || preset?.font);
  const customPage = Boolean(preset || ps['doc-color'] || ps['page-bg'] || ps['text-color'] || ps['background-color'] || ps['page-bg-image']);
  const baseSheet = ps['doc-color'] || preset?.sheet || firstColor(ps['background-color']);
  const sheetLum = hexLuminance(baseSheet);
  const themePage = sheetLum !== null ? sheetLum < 128 : (theme === 'dark' && !customPage);
  const sheetBg = baseSheet || (themePage ? '#1f1f1f' : '#fff');
  const pageBg = ps['page-bg'] || preset?.pageBg || (themePage ? '#161616' : '#fcfdfe');
  const pageBgImg = ps['page-bg-image'] || '';
  const rawText = ps['text-color'] || preset?.text;
  const rawTextLum = hexLuminance(rawText);
  const textLowContrast = rawTextLum !== null && (themePage ? rawTextLum < 128 : rawTextLum > 180);
  const textColor = rawText && !textLowContrast ? rawText : (themePage ? '#e8e8e8' : '#1f2225');
  const sepStyle = ps['separator-style'] || preset?.separator || 'line';
  const pageWidth = ps['page-width'] || 'regular';
  const spacing = ps['spacing'] || 'dynamic';
  const wordCount = doc ? countChars(doc.blocks || []) : 0;
  const annotations = doc?.annotations || [];
  const showLoadingTemplates = templateOpen && templates.length === 0;
  const subtitle = search.trim() ? (searching ? '正在搜索…' : `${filteredDocs.length} 条结果`) : `${filteredDocs.length} 篇文档`;
  const quickActions = [
    { key: 'new', label: '新建文档', hint: '创建一篇空白文档', icon: <FilePlus size={16} />, run: () => void createDoc() },
    { key: 'templates', label: '模板中心', hint: '从模板新建文档', icon: <LayoutTemplate size={16} />, run: () => void openTemplates() },
  ];
  const insertQueryNorm = insertQuery.trim().toLowerCase();
  const insertGroups = INSERT_GROUPS
    .map((g) => ({ ...g, items: insertQueryNorm ? g.items.filter((it) => it.label.toLowerCase().includes(insertQueryNorm)) : g.items }))
    .filter((g) => g.items.length > 0);
  const sidebarSwitch = doc ? (
    <div className='sidebar-mode-pill' role='tablist' aria-label='侧栏切换'>
      <span className='sidebar-mode-dots' aria-hidden='true'>
        <i className={'sidebar-mode-dot' + (!tocOpen ? ' active' : '')} />
        <i className={'sidebar-mode-dot' + (tocOpen ? ' active' : '')} />
      </span>
      <button type='button' role='tab' aria-selected={!tocOpen} title='文件夹' aria-label='文件夹' className={'sidebar-mode-tab' + (!tocOpen ? ' active' : '')} onClick={() => setTocOpen(false)}><FolderFillIcon /></button>
      <button type='button' role='tab' aria-selected={tocOpen} title='文档目录' aria-label='文档目录' className={'sidebar-mode-tab' + (tocOpen ? ' active' : '')} onClick={() => setTocOpen(true)}><DocFillIcon /></button>
    </div>
  ) : null;

  const docLoadingRoute = !doc && docIdFromPath() !== null;
  const appDocMode = Boolean(doc) || docLoadingRoute;
  return (
    <div className={'app' + (appDocMode ? ' doc-mode' : '') + (doc && inspectorOpen ? ' has-inspector' : '')}>
      {doc ? (
        <header className={'topbar doc-topbar' + (doc.cover ? ' over-cover' : '')} style={{ '--cw-topbar-bg': pageBg, color: themePage ? '#e8e8e8' : undefined } as CSSProperties}>
          <div className='topbar-left'>
            <button className='round-btn' title='返回文档列表' onClick={goHome}><ArrowLeft size={18} /></button>
            <button className={'round-btn' + (inspectorOpen && inspectorTab === 'insert' ? ' active' : '')} title='插入' onClick={() => toggleInspector('insert')}><Plus size={18} /></button>
            {parentDoc ? <button className='parent-back-btn' title='返回父页' onClick={() => void openDoc(parentDoc.id)}><ArrowLeft size={13} /> 返回父页</button> : null}
            <span className={'breadcrumb' + (parentChain.length ? ' has-parent' : '')}>
              {parentChain.length ? parentChain.map((p, i) => (
                <span key={p.id} className='crumb-item'>
                  {i > 0 ? <span className='crumb-sep'>›</span> : null}
                  <button className='crumb-btn' onClick={() => void openDoc(p.id)}>{p.icon ? p.icon + ' ' : ''}{p.title || '未命名文档'}</button>
                </span>
              )) : (
                <>
                  {doc.folderId ? (<><span className='crumb-root'>{folders.find((f) => f.id === doc.folderId)?.name || '所有文档'}</span><span className='crumb-slash'>/</span></>) : null}
                  <span className='crumb-current'>{doc.title || '未命名文档'}</span>
                </>
              )}
            </span>
          </div>
          <div className={'save-status ' + status}>
            {status === 'saving' ? <Loader2 size={13} className='spin' /> : status === 'saved' ? <Check size={13} /> : status === 'error' ? <AlertCircle size={13} /> : null}
            {status === 'saving' ? '保存中…' : status === 'saved' ? '已保存' : status === 'error' ? '保存失败' : ''}
          </div>
          <div className='topbar-actions' onClick={(e) => e.stopPropagation()}>
            <span className='topbar-avatar' title={currentSpace?.name || '我'} aria-hidden='true'>{currentSpace?.icon || (currentSpace?.name || '我').slice(0, 1)}</span>
            <button className='share-pill' title='共享' onClick={() => { setShareCopied(false); setShareOpen(true); }}><Users size={15} /> 共享</button>
            <div className='tool-capsule' onMouseDown={(e) => e.preventDefault()}>
              <button className={'capsule-icon comment-top-btn' + (inspectorOpen && inspectorTab === 'comments' ? ' active' : '')} title='查看评论与回应' aria-label='查看评论与回应' onClick={() => toggleInspector('comments')}><MessageSquarePlus size={17} />{annotations.length ? <span className='comment-count-badge'>{annotations.length}</span> : null}</button>
              <button className={'capsule-icon' + (inspectorOpen && inspectorTab === 'format' ? ' active' : '')} title='格式' aria-label='格式' onClick={() => toggleInspector('format')}><Type size={17} /></button>
              <button className={'capsule-icon' + (inspectorOpen && inspectorTab === 'style' ? ' active' : '')} title='样式' aria-label='样式' onClick={() => toggleInspector('style')}><Palette size={16} /></button>
              <button className={'capsule-icon' + (inspectorOpen && inspectorTab === 'info' ? ' active' : '')} title='信息' aria-label='信息' onClick={() => toggleInspector('info')}><Info size={16} /></button>
            </div>
            <input ref={coverFileRef} type='file' accept='image/*' className='hidden-file' onChange={onCoverFile} />
          </div>
        </header>
        ) : appDocMode ? (
          <header className='topbar doc-topbar' aria-hidden='true' />
        ) : null}
      <div className='app-body'>
      <aside className={'sidebar' + (doc ? ' has-doc-pill' : '')} style={doc && tocOpen ? { display: 'none' } : undefined}>
        <div className='sb-head'>
          <div className='space-switch-wrap' onClick={(e) => e.stopPropagation()}>
            <button className='space-switch' onClick={() => setSpaceMenuOpen((v) => !v)}>
              <span className='space-avatar'>{currentSpace?.icon || '🏠'}</span>
              <span className='space-name'>{currentSpace?.name || '我的空间'}</span>
              <ChevronDown size={14} />
            </button>
            {spaceMenuOpen ? (
              <div className='space-menu'>
                {spaces.map((sp) => (
                  <button key={sp.id} className={'space-option' + (sp.id === spaceId ? ' active' : '')} onClick={() => switchSpace(sp.id)}>
                    <span>{sp.icon}</span>{sp.name}
                  </button>
                ))}
                <button className='space-option new' onClick={() => void createSpace()}><Plus size={14} /> 新建空间</button>
              </div>
            ) : null}
          </div>
        </div>

        <div className='sb-nav'>
          <button className='sb-row sb-new' onClick={() => void createDoc()}><FilePlus size={16} /><span>新建文档</span></button>
          <button className={'sb-row' + (viewFilter.kind === 'all' && !searchResults && !doc ? ' active' : '')} onClick={() => { setViewFilter({ kind: 'all' }); setSearch(''); goHome(); }}><FileText size={16} /><span>所有文档</span></button>
          <button className='sb-row' onClick={() => { setQuickQuery(''); setQuickResults([]); setQuickIndex(0); setQuickOpen(true); }}><Search size={16} /><span>快速打开</span><kbd className='sb-kbd'>⌘K</kbd></button>
        </div>

        <div className='sidebar-scroll sb-scroll'>
          <section className='sb-section'>
            <div className='sb-title'>收藏</div>
            {starredDocs.length ? (
              <div className='sb-list'>{starredDocs.map((d) => <button key={d.id} className='sb-doc-row' onClick={() => openFromList(d)}><Star size={13} fill='currentColor' /><span>{d.title || '未命名文档'}</span></button>)}</div>
            ) : <div className='sb-hint'>收藏项目以便快速访问</div>}
          </section>

          <section className='sb-section'>
            <div className='sb-title'>文件夹</div>
            <div className={'sb-folder-row' + (viewFilter.kind === 'folder' && !viewFilter.id ? ' active' : '')}>
              <button className='sb-caret' aria-label={rootOpen ? '收起文件夹' : '展开文件夹'} aria-expanded={rootDocs.length ? rootOpen : undefined} disabled={!rootDocs.length} onClick={() => { if (rootDocs.length) setOpenFolders((prev) => ({ ...prev, '': !prev[''] })); }}>
                <ChevronRight size={14} className={rootOpen ? 'open' : ''} />
              </button>
              <button className='sb-folder-main' onClick={() => openFolder('')}><Inbox size={16} /><span className='sb-folder-name'>未分类</span></button>
              <span className='sb-folder-count'>{folderCounts.get('') || 0}</span>
            </div>
            {rootOpen ? rootDocs.map((d) => (
              <button key={'fdoc-' + d.id} className={'sb-doc-row sb-folder-doc' + (doc?.id === d.id ? ' active' : '')} style={{ paddingLeft: 30 }} onClick={() => openFromList(d)}>
                {d.icon ? <span>{d.icon}</span> : <FileText size={13} />}
                <span>{d.title || '未命名文档'}</span>
              </button>
            )) : null}
            {renderFolders('', 0)}
            <button className='sb-add-folder' onClick={() => void createFolder()}><Plus size={13} /> 新建文件夹</button>
          </section>

          <section className='sb-section'>
            <div className='sb-title'>标签</div>
            {allTags.length ? (
              <div className='sb-list'>{allTags.map((t) => <button key={t} className={'sb-tag-row' + (viewFilter.kind === 'tag' && viewFilter.tag === t ? ' active' : '')} onClick={() => openTag(t)}><Hash size={13} />{t}</button>)}</div>
            ) : <div className='sb-hint'>固定关键标签以便快速访问</div>}
          </section>
        </div>

        <div className='sidebar-foot sb-foot'>
          <button className='ghost-btn sb-theme-btn' title={`主题：${themePref === 'system' ? '跟随系统' : themePref === 'dark' ? '深色' : '浅色'}（点击切换）`} aria-label='切换主题' onClick={() => setThemePref((t) => (t === 'dark' ? 'light' : t === 'light' ? 'system' : 'dark'))}>
            {themePref === 'system' ? <Monitor size={15} /> : theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button className='ghost-btn' title='回收站' aria-label='回收站' onClick={() => void openTrash()}><Trash2 size={15} /></button>
          <button className='ghost-btn' title='备份' aria-label='备份' onClick={() => void openBackups()}><Database size={15} /></button>
          <button className='ghost-btn' title='导入' aria-label='导入' onClick={onPickFile} disabled={importing}>{importing ? <Loader2 size={15} className='spin' /> : <Upload size={15} />}</button>
          <button className='ghost-btn' title='退出' aria-label='退出' onClick={() => void logout()}><LogOut size={15} /></button>
          <input ref={fileRef} type='file' accept='.json,.md,.markdown,.txt,.zip,application/json,text/markdown,text/plain,application/zip' className='hidden-file' onChange={onImportFile} />
        </div>
        {doc && !tocOpen ? sidebarSwitch : null}
      </aside>
            {doc && tocOpen ? (
              <aside className='sidebar sidebar-toc doc-toc-panel has-doc-pill' aria-label='文档目录'>
                <div className='doc-toc-doc'>
                  <span className='doc-toc-doc-icon'>{doc.icon || <FileText size={22} />}</span>
                  <div className='doc-toc-doc-meta'>
                    <div className='doc-toc-doc-title'>{doc.title || '未命名文档'}</div>
                    <div className='doc-toc-doc-time'>{relativeTime(doc.updatedAt)}</div>
                  </div>
                </div>
                <div className='doc-toc-tabs' role='tablist'>
                  <button type='button' role='tab' aria-selected={tocTab === 'outline'} title='目录' aria-label='目录' className={'doc-toc-tab' + (tocTab === 'outline' ? ' active' : '')} onClick={() => setTocTab('outline')}><List size={16} /></button>
                  <button type='button' role='tab' aria-selected={tocTab === 'attachments'} title='附件' aria-label='附件' className={'doc-toc-tab' + (tocTab === 'attachments' ? ' active' : '')} onClick={() => setTocTab('attachments')}><Paperclip size={16} /></button>
                  <button type='button' role='tab' aria-selected={tocTab === 'search'} title='搜索' aria-label='搜索' className={'doc-toc-tab' + (tocTab === 'search' ? ' active' : '')} onClick={() => setTocTab('search')}><Search size={16} /></button>
                </div>
                {tocTab === 'outline' ? (
                  <>
                    <div className='doc-toc-label'>目录</div>
                    <div className='doc-toc-list'>
                      <button type='button' className={'doc-toc-item doc-toc-self' + (!tocActiveId ? ' active' : '')} onClick={jumpToDocTop}><span className='doc-toc-self-icon'>{doc.icon || <FileText size={15} />}</span><span className='doc-toc-text'>{doc.title || '未命名文档'}</span></button>
                      {tocOutline.map((h) => (
                        h.kind === 'page'
                          ? <button key={h.id} type='button' className={'doc-toc-item doc-toc-subpage' + (tocActiveId === h.id ? ' active' : '')} onClick={() => jumpToTocBlock(h.id)}><span className='doc-toc-subicon'>{h.icon || <FileText size={15} />}</span><span className='doc-toc-text'>{h.text}</span></button>
                          : <button key={h.id} type='button' className={'doc-toc-item doc-toc-heading' + (tocActiveId === h.id ? ' active' : '')} onClick={() => jumpToTocBlock(h.id)}><span className='doc-toc-text'>{h.text}</span></button>
                      ))}
                      {tocOutline.length === 0 ? <div className='doc-toc-empty'>暂无标题</div> : null}
                    </div>
                  </>
                ) : null}
                {tocTab === 'search' ? (
                  <>
                    <div className='doc-toc-label'>查找</div>
                    <div className='doc-toc-search'><Search size={13} /><input value={tocQuery} onChange={(e) => setTocQuery(e.target.value)} placeholder='在页面上查找文本' aria-label='在文档中查找' /></div>
                    {tocQuery.trim() && tocResults.length ? <div className='doc-toc-list'>{tocResults.map((r) => <button key={r.id} type='button' className={'doc-toc-item' + (tocActiveId === r.id ? ' active' : '')} onClick={() => jumpToTocBlock(r.id)}><span className='doc-toc-text'>{r.text}</span></button>)}</div> : <div className='doc-toc-empty'>暂无结果</div>}
                  </>
                ) : null}
                {tocTab === 'attachments' ? (
                  <>
                    <div className='doc-toc-label'>附件</div>
                    <div className='doc-toc-attach-tabs' role='tablist'>
                      {(['media', 'links', 'files'] as const).map((k) => (
                        <button key={k} type='button' role='tab' aria-selected={tocAttachTab === k} className={'doc-toc-attach-tab' + (tocAttachTab === k ? ' active' : '')} onClick={() => setTocAttachTab(k)}>{k === 'media' ? '媒体' : k === 'links' ? '链接' : '文件'}</button>
                      ))}
                    </div>
                    {tocAttachments.filter((a) => a.cat === tocAttachTab).length ? (
                      <div className='doc-toc-list'>
                        {tocAttachments.filter((a) => a.cat === tocAttachTab).map((a) => (
                          <button key={a.id} type='button' className={'doc-toc-item' + (tocActiveId === a.id ? ' active' : '')} onClick={() => jumpToTocBlock(a.id)}><span className='doc-toc-kind'>{a.kind}</span><span className='doc-toc-text'>{a.label}</span></button>
                        ))}
                      </div>
                    ) : <div className='doc-toc-empty'>暂无附件</div>}
                  </>
                ) : null}
                {sidebarSwitch}
              </aside>
            ) : null}


      <main className={'main' + (doc && inspectorOpen ? ' with-inspector' : '')}>
        {doc ? (
          <>
            <div className={'editor-scroll' + (doc.cover ? ' has-cover' : '') + (pageBgImg ? ' has-page-bg' : '') + ' spacing-' + spacing} style={doc.cover ? { ...coverStyle(doc.cover), backgroundAttachment: 'scroll' } : pageBgImg ? { backgroundImage: `url(${pageBgImg})`, backgroundSize: 'cover', backgroundPosition: 'center' } : { background: pageBg }}>
              <div className='doc-sheet' style={{ background: sheetBg }}>
              <div className={'doc-page sep-' + sepStyle + (doc.icon ? '' : ' no-icon') + (themePage ? ' theme-page' : ' page-custom') + (pageWidth === 'wide' ? ' page-wide' : '')} style={{ ...(pageFont ? { fontFamily: pageFont } : {}), ...({ '--doc-font': pageFont || 'inherit' } as CSSProperties), color: textColor, maxWidth: pageWidth === 'wide' ? 1104 : 816 }}>
                <div className='doc-title-block' onClick={(e) => e.stopPropagation()}>
                  {doc.icon ? (
                    <div className='icon-picker-wrap'>
                      <button className='doc-icon-btn big' title='页面图标' onClick={() => { setIconPickerOpen((v) => !v); setCoverMenuOpen(false); }}>{doc.icon}</button>
                      {iconPickerOpen ? (
                        <div className='emoji-pop'>
                          <div className='emoji-grid'>{EMOJIS.map((e) => <button key={e} className='emoji-cell' onClick={() => void chooseIcon(e)}>{e}</button>)}</div>
                          <button className='emoji-clear' onClick={() => void chooseIcon('')}>移除图标</button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <input ref={titleInputRef} className='doc-title-input' value={doc.title} onChange={(e) => changeTitle(e.target.value)} onBlur={(e) => void commitTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} placeholder='未命名文档' spellCheck={false} />
                </div>
                <div className='editor-body'>
                  {loadingDoc ? <div className='loading-doc'><Loader2 size={18} className='spin' /> 加载中…</div> : null}
                  <Suspense fallback={<div className='loading-doc'><Loader2 size={18} className='spin' /> 加载编辑器…</div>}><EditorPane key={doc.id + ':' + editorEpoch} docId={doc.id} blocks={doc.blocks} saveBlocks={saveBlocks} onReady={handleReady} onStatus={handleStatus} onOpenDoc={openDocFromBlock} mentionDocs={mentionDocs} skipUnmountSaveRef={skipEditorFlushRef} tableStyles={doc.tableStyles || EMPTY_TABLE_STYLES} onTableStylesChange={(next) => void patchDoc(doc.id, { tableStyles: next })} /></Suspense>
                  {editorReady && backlinks.length > 0 ? (
                    <div className='backlinks'>
                      <div className='backlinks-title'>反向链接 · {backlinks.length}</div>
                      {backlinks.map((b) => (
                        <button key={b.id} className='backlinks-row' onClick={() => openFromList(b)}>
                          <span className='backlinks-icon'>{b.icon || <FileText size={14} />}</span>
                          <span className='backlinks-name'>{b.title || '未命名文档'}</span>
                          <span className='backlinks-arrow'>↗</span>
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
              </div>
            </div>

          </>
        ) : docLoadingRoute ? (
          <div className='editor-scroll' aria-hidden='true'><div className='doc-sheet' /></div>
        ) : (
          <div className='gallery-wrap'>
            <div className='gallery-head'>
              <div className='gallery-head-left'>
                <button className='gallery-add' title='新建文档' onClick={() => void createDoc()}><Plus size={20} /></button>
                <div>
                  <h1 className='gallery-title'>{search.trim() ? `搜索「${search.trim()}」` : viewTitle}</h1>
                  <div className='gallery-sub'>{subtitle}</div>
                </div>
              </div>
              <div className='gallery-actions'>
                <div className='gallery-search'><Search size={14} /><input value={search} onChange={(e) => { const v = e.target.value; setSearch(v); if (v.trim()) { setDoc(null); setActiveId(null); } }} placeholder='搜索全部内容' /></div>
                <button className='pill-btn' onClick={() => void openTemplates()}><LayoutTemplate size={15} /> 模板</button>
              </div>
            </div>

            {filteredDocs.length === 0 ? (
              <div className='gallery-empty'>
                <div className='empty-icon'><FileText size={30} /></div>
                <h2>{search.trim() ? '没有找到匹配的文档' : '开始写点什么'}</h2>
                <p>{search.trim() ? '换个关键词试试，或者新建一篇文档。' : '新建一篇文档、从模板中心选一个模板，或者导入 Craft 模板 JSON / Markdown / ZIP 导出包。'}</p>
                <div className='empty-actions'>
                  <button className='new-btn inline' onClick={() => void createDoc()}><Plus size={17} /> 新建文档</button>
                  <button className='ghost-btn bordered' onClick={() => void openTemplates()}><LayoutTemplate size={15} /> 模板中心</button>
                  <button className='ghost-btn bordered' onClick={onPickFile}><Upload size={15} /> 导入文件</button>
                </div>
              </div>
            ) : (
              <Suspense fallback={<div className='gallery-loading'><Loader2 size={16} className='spin' /> 加载中…</div>}><DocGallery docs={filteredDocs} onOpen={openFromList} theme={theme} /></Suspense>
            )}
          </div>
        )}
      </main>
      {doc ? (
        <>
            {inspectorOpen ? (
              <div className='side-panel inspector-panel' onClick={(e) => e.stopPropagation()}>
                <div className='inspector-tabs'>
                  {(['insert', 'format', 'style', 'info', 'comments'] as const).map((t) => (
                    <button key={t} className={'inspector-tab' + (inspectorTab === t ? ' active' : '')} onClick={() => setInspectorTab(t)}>
                      {t === 'insert' ? '插入' : t === 'format' ? '格式' : t === 'style' ? '样式' : t === 'info' ? '信息' : '批注' + (annotations.length ? ' ' + annotations.length : '')}
                    </button>
                  ))}
                  <button className='icon-btn inspector-close' title='关闭面板' onClick={() => setInspectorOpen(false)}><X size={15} /></button>
                </div>
                {inspectorTab === 'insert' ? (
                  <div className='panel-body insert-tab'>
                    <div className='insert-hint'>点击项目，将其插入到当前块下方</div>
                    <div className='insert-search-row'>
                      <Search size={14} />
                      <input className='inspector-search' value={insertQuery} onChange={(e) => setInsertQuery(e.target.value)} placeholder='搜索插入内容' aria-label='搜索插入内容' />
                    </div>
                    {insertGroups.map((g) => (
                      <div key={g.title} className='insert-group'>
                        <div className='insert-section-label'>{g.title}</div>
                        <div className='insert-grid'>
                          {g.items.map((it, i) => (
                            <button key={g.title + it.label + i} className='insert-tile' title={it.label} onClick={() => runInsert(it.action, it.note)}>
                              <span className='insert-preview'><InsertPreview kind={it.preview} /></span>
                              <span className='insert-tile-label'>{it.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                    {insertGroups.length === 0 ? <div className='insert-empty'>没有匹配的插入项</div> : null}
                  </div>
                ) : null}
                {inspectorTab === 'format' ? (
                  <div className='panel-body format-tab' onMouseDown={(e) => e.preventDefault()}>
                    <div className='fmt-seg'>
                      <button className={'fmt-seg-btn' + (activeStyles.bold ? ' active' : '')} aria-pressed={!!activeStyles.bold} title='加粗' onClick={() => toggleInline('bold')}><Bold size={15} /></button>
                      <button className={'fmt-seg-btn' + (activeStyles.italic ? ' active' : '')} aria-pressed={!!activeStyles.italic} title='斜体' onClick={() => toggleInline('italic')}><Italic size={15} /></button>
                      <button className={'fmt-seg-btn' + (activeStyles.underline ? ' active' : '')} aria-pressed={!!activeStyles.underline} title='下划线' onClick={() => toggleInline('underline')}><Underline size={15} /></button>
                      <button className={'fmt-seg-btn' + (activeStyles.strike ? ' active' : '')} aria-pressed={!!activeStyles.strike} title='删除线' onClick={() => toggleInline('strike')}><Strikethrough size={15} /></button>
                      <button className={'fmt-seg-btn' + (activeStyles.code ? ' active' : '')} aria-pressed={!!activeStyles.code} title='行内代码' onClick={() => toggleInline('code')}><Code size={15} /></button>
                      <button className='fmt-seg-btn' title='行内公式' onClick={() => { setInlineMathDraft('E = mc^2'); setInlineMathOpen(true); }}><Sigma size={15} /></button>
                    </div>
                    <div className='fmt-seg'>
                      <button className={'fmt-seg-btn' + (activeBlockType === 'checkListItem' ? ' active' : '')} aria-pressed={activeBlockType === 'checkListItem'} title='任务列表' onClick={() => setBlockType(activeBlockType === 'checkListItem' ? 'paragraph' : 'checkListItem')}><ListTodo size={15} /></button>
                      <button className={'fmt-seg-btn' + (activeBlockType === 'toggleListItem' ? ' active' : '')} aria-pressed={activeBlockType === 'toggleListItem'} title='折叠列表' onClick={() => setBlockType(activeBlockType === 'toggleListItem' ? 'paragraph' : 'toggleListItem')}><ChevronRight size={15} /></button>
                      <button className={'fmt-seg-btn' + (activeBlockType === 'bulletListItem' ? ' active' : '')} aria-pressed={activeBlockType === 'bulletListItem'} title='无序列表' onClick={() => setBlockType(activeBlockType === 'bulletListItem' ? 'paragraph' : 'bulletListItem')}><List size={15} /></button>
                      <button className={'fmt-seg-btn' + (activeBlockType === 'numberedListItem' ? ' active' : '')} aria-pressed={activeBlockType === 'numberedListItem'} title='编号列表' onClick={() => setBlockType(activeBlockType === 'numberedListItem' ? 'paragraph' : 'numberedListItem')}><ListOrdered size={15} /></button>
                    </div>
                    <div className='fmt-row'>
                      <div className='fmt-seg'>
                        <button className='fmt-seg-btn' title='减少缩进' onClick={() => indentCurrent(false)}><IndentDecrease size={15} /></button>
                        <button className='fmt-seg-btn' title='增加缩进' onClick={() => indentCurrent(true)}><IndentIncrease size={15} /></button>
                      </div>
                      <div className='fmt-seg'>
                        <button className={'fmt-seg-btn' + (activeAlign === 'left' ? ' active' : '')} aria-pressed={activeAlign === 'left'} title='左对齐' onClick={() => setBlockProp({ textAlignment: 'left' })}><AlignLeft size={15} /></button>
                        <button className={'fmt-seg-btn' + (activeAlign === 'center' ? ' active' : '')} aria-pressed={activeAlign === 'center'} title='居中' onClick={() => setBlockProp({ textAlignment: 'center' })}><AlignCenter size={15} /></button>
                        <button className={'fmt-seg-btn' + (activeAlign === 'right' ? ' active' : '')} aria-pressed={activeAlign === 'right'} title='右对齐' onClick={() => setBlockProp({ textAlignment: 'right' })}><AlignRight size={15} /></button>
                        <button className={'fmt-seg-btn' + (activeAlign === 'justify' ? ' active' : '')} aria-pressed={activeAlign === 'justify'} title='两端对齐' onClick={() => setBlockProp({ textAlignment: 'justify' })}><AlignJustify size={15} /></button>
                      </div>
                    </div>
                    <div className='panel-label'>布局</div>
                    <div className='layout-cards'>
                      <button className={'layout-card' + (blockLayout === 'small' ? ' active' : '')} title='小布局' onClick={() => applyBlockLayout('small')}><span className='layout-mini small'><i className='layout-thumb' /><i /></span></button>
                      <button className={'layout-card' + (blockLayout === 'mid' ? ' active' : '')} title='常规布局' onClick={() => applyBlockLayout('mid')}><span className='layout-mini mid'><i className='layout-thumb' /><i /></span></button>
                      <button className={'layout-card' + (blockLayout === 'large' ? ' active' : '')} title='大布局' onClick={() => applyBlockLayout('large')}><span className='layout-mini large'><i className='layout-thumb' /><i /></span></button>
                    </div>
                    <div className='panel-label'>装饰</div>
                    <div className='fmt-seg'>
                      <button className={'fmt-seg-btn fmt-deco' + (activeBlockType === 'quote' ? ' active' : '')} aria-pressed={activeBlockType === 'quote'} title='焦点装饰：转为引用 / 再次点击取消' onClick={() => setBlockType(activeBlockType === 'quote' ? 'paragraph' : 'quote')}><span className='fmt-bar' /> 焦点</button>
                      <button className={'fmt-seg-btn fmt-deco' + (activeBlockBg === 'gray' ? ' active' : '')} aria-pressed={activeBlockBg === 'gray'} title='块装饰：灰底' onClick={() => setBlockProp({ backgroundColor: activeBlockBg === 'gray' ? 'default' : 'gray' })}>块</button>
                    </div>
                    <div className='panel-label'>颜色</div>
                    <div className='fmt-colors'>
                      {INLINE_TEXT_COLORS.map((b) => <button key={b.value} title={b.label} aria-pressed={(activeStyles.textColor || activeBlockTextColor || 'default') === b.value} className={'fmt-color' + ((activeStyles.textColor || activeBlockTextColor || 'default') === b.value ? ' active' : '')} style={{ background: b.css }} onClick={() => setInlineTextColor(b.value)} />)}
                    </div>
                  </div>
                ) : null}
                {inspectorTab === 'style' ? (
                  <div className='panel-body style-tab'>
                    <div className='style-hero' style={{ background: styleHeroBg(preset?.id || '', pageBg, sheetBg) }}>
                      <div className='style-hero-sheet' style={{ background: sheetBg }}>
                        <span className='style-hero-label'>{preset?.name || 'Custom'}</span>
                      </div>
                    </div>
                    <div className='style-pills'>
                      <button className='style-pill' onClick={() => setShowStylePresets((v) => !v)}><span className='style-pill-ico'>🎨</span> 所有样式</button>
                      <button className='style-pill' aria-expanded={showCustomStyle} onClick={() => setShowCustomStyle((v) => !v)}><span className='style-pill-ico'>✨</span> 定制风格</button>
                    </div>
                    {showCustomStyle ? (
                      <div className='style-custom-panel'>
                        <div className='style-section-label'>自定义配色</div>
                        <label className='style-custom-row'><span>页面背景</span><input type='color' aria-label='自定义页面背景' value={toHexColor(pageBg, themePage ? '#161616' : '#f3f1ed')} onChange={(e) => applyPageStyle({ 'page-bg': e.target.value })} /></label>
                        <label className='style-custom-row'><span>文档颜色</span><input type='color' aria-label='自定义文档颜色' value={toHexColor(sheetBg, themePage ? '#1f1f1f' : '#ffffff')} onChange={(e) => applyPageStyle({ 'doc-color': e.target.value })} /></label>
                        <label className='style-custom-row'><span>文本颜色</span><input type='color' aria-label='自定义文本颜色' value={toHexColor(textColor, themePage ? '#e8e8e8' : '#1d1d1f')} onChange={(e) => applyPageStyle({ 'text-color': e.target.value })} /></label>
                        <button type='button' className='style-custom-reset' onClick={() => applyPageStyle({ 'page-bg': '', 'doc-color': '', 'text-color': '' })}>恢复默认配色</button>
                        <div className='panel-hint'>自定义颜色会随文档保存；字体、宽页与间距可在下方继续调整。</div>
                      </div>
                    ) : null}
                    {showStylePresets ? (
                      <div className='preset-grid'>
                        {STYLE_PRESETS.map((p) => (
                          <button key={p.id} className={'preset-card' + ((ps['style-preset'] || '') === p.id ? ' active' : '')} onClick={() => { applyPageStyle({ 'style-preset': p.id, 'doc-color': p.sheet, 'page-bg': p.pageBg, 'text-color': p.text, 'font-family': p.font, 'separator-style': p.separator }); setShowStylePresets(false); }}>
                            <span className='preset-preview' style={{ background: p.sheet, color: p.text, borderColor: p.pageBg }}><b>Aa</b></span>
                            <span className='preset-name'>{p.name}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <div className='style-section-label'>颜色</div>
                    <div className='style-row'>
                      <span>背景</span>
                      <button className='style-swatch-btn page-bg-swatch' title='页面背景' style={{ background: pageBg }} onClick={() => setStyleColorMenu(styleColorMenu === 'page-bg' ? null : 'page-bg')} />
                    </div>
                    {styleColorMenu === 'page-bg' ? (
                      <div className='style-inline-pop'>
                        {PAGE_BGS.map((b) => <button key={b.label} title={b.label} className={'color-swatch' + ((ps['page-bg'] || '') === b.value ? ' active' : '')} style={{ background: b.value || '#e7e6ea' }} onClick={() => { applyPageStyle({ 'page-bg': b.value }); setStyleColorMenu(null); }} />)}
                      </div>
                    ) : null}
                    <div className='style-row'>
                      <span>文档颜色</span>
                      <button className='style-swatch-btn' title='文档颜色' style={{ background: sheetBg }} onClick={() => setStyleColorMenu(styleColorMenu === 'doc-color' ? null : 'doc-color')} />
                    </div>
                    {styleColorMenu === 'doc-color' ? (
                      <div className='style-inline-pop'>
                        {DOC_COLORS.map((b) => {
                          const lum = hexLuminance(b.value);
                          return <button key={b.label} title={b.label} className={'color-swatch' + ((ps['doc-color'] || '') === b.value ? ' active' : '')} style={{ background: b.value || sheetBg }} onClick={() => { applyPageStyle({ 'doc-color': b.value, ...(lum !== null ? { 'text-color': lum < 128 ? '#f5f5f7' : '#1d1d1f' } : {}) }); setStyleColorMenu(null); }} />;
                        })}
                      </div>
                    ) : null}
                    <div className='style-row'>
                      <span>文本颜色</span>
                      <button className='style-swatch-btn' title='文本颜色' style={{ background: textColor }} onClick={() => setStyleColorMenu(styleColorMenu === 'text-color' ? null : 'text-color')} />
                    </div>
                    {styleColorMenu === 'text-color' ? (
                      <div className='style-inline-pop'>
                        {TEXT_COLORS.map((b) => <button key={b.label} title={b.label} className={'color-swatch' + ((ps['text-color'] || '') === b.value ? ' active' : '')} style={{ background: b.value || '#2c2d30' }} onClick={() => { applyPageStyle({ 'text-color': b.value }); setStyleColorMenu(null); }} />)}
                      </div>
                    ) : null}
                    <div className='style-section-label'>封面</div>
                    <div className='style-row'>
                      <span>封面图片</span>
                      <span className='style-row-actions'>
                        {doc.cover ? <button className='style-swatch-btn' title='移除封面' style={{ backgroundImage: `url(${doc.cover})`, backgroundSize: 'cover', backgroundPosition: 'center' }} onClick={() => void chooseCover('')} /> : null}
                        <button className='style-plus-btn' title='上传封面' onClick={() => coverFileRef.current?.click()}>+</button>
                      </span>
                    </div>
                    <div className='style-section-label'>分隔符样式</div>
                    <div className='seg-track'>
                      {SEPARATORS.map((s) => <button key={s.value} className={'seg-option' + ((((ps['separator-style'] || preset?.separator || 'line') === s.value) || (s.value === 'dotted' && ps['separator-style'] === 'doodle')) ? ' active' : '')} onClick={() => applyPageStyle({ 'separator-style': s.value })}>{s.label}</button>)}
                    </div>
                    <div className='style-section-label'>字体</div>
                    <div className='seg-track'>
                      {FONTS.map((f) => <button key={f.value} title={f.label} className={'seg-option' + ((ps['font-family'] || preset?.font || 'system') === f.value ? ' active' : '')} onClick={() => applyPageStyle({ 'font-family': f.value })}>{f.value === 'system' ? 'Aa' : f.value === 'system-serif' ? 'Ss' : f.value === 'system-mono' ? 'Mono' : 'Rr'}</button>)}
                    </div>
                    <div className='style-section-label'>高级</div>
                    <div className='style-row'>
                      <span>宽页</span>
                      <button type='button' role='switch' aria-checked={pageWidth === 'wide'} className={'switch' + (pageWidth === 'wide' ? ' on' : '')} onClick={() => applyPageStyle({ 'page-width': pageWidth === 'wide' ? 'regular' : 'wide' })}><span /></button>
                    </div>
                    <div className='style-row'>
                      <span>紧凑间距</span>
                      <button type='button' role='switch' aria-checked={spacing === 'classic'} className={'switch' + (spacing === 'classic' ? ' on' : '')} onClick={() => applyPageStyle({ 'spacing': spacing === 'classic' ? 'dynamic' : 'classic' })}><span /></button>
                    </div>
                    <div className='panel-hint'>点击色块选择颜色；预设 / 字体 / 分隔线 / 宽页随文档保存。</div>
                  </div>
                ) : null}
                {inspectorTab === 'comments' ? (
                  <div className='panel-body comments-tab'>
                    <div className='panel-label'>评论与回应 · {annotations.length}</div>
                    {annotations.length ? (
                      <div className='annotation-list'>
                        {[...annotations].reverse().map((a) => (
                          <div key={a.id} className='annotation-row'>
                            <div className='annotation-head'>
                              {a.kind === 'reaction' ? <span className='annotation-emoji'>{a.emoji}</span> : <span className='annotation-kind'>评论</span>}
                              <span className='annotation-time'>{new Date(a.createdAt).toLocaleString('zh-CN')}</span>
                              <button type='button' className='annotation-delete' title='删除批注' aria-label='删除批注' onClick={() => removeAnnotation(a.id)}><X size={12} /></button>
                            </div>
                            <div className='annotation-quote'>“{a.quote}”</div>
                            {a.text ? <div className='annotation-text'>{a.text}</div> : null}
                          </div>
                        ))}
                      </div>
                    ) : <div className='panel-hint'>选中文字后，从底部胶囊添加评论或表情回应。</div>}
                  </div>
                ) : null}
                {inspectorTab === 'info' ? (
                  <div className='panel-body'>
                    <div className='info-tabs'>
                      <button className={'info-tab' + (infoTab === 'info' ? ' active' : '')} onClick={() => setInfoTab('info')}>页面信息</button>
                      <button className={'info-tab' + (infoTab === 'actions' ? ' active' : '')} onClick={() => setInfoTab('actions')}>操作</button>
                    </div>
                    {infoTab === 'info' ? (
                      <div className='panel-body'>
                        <div className='panel-label'>属性</div>
                        <div className='info-row'><span>已创建</span><span>{new Date(doc.createdAt).toLocaleString('zh-CN')}</span></div>
                        <div className='info-row'><span>已更新</span><span>{new Date(doc.updatedAt).toLocaleString('zh-CN')}</span></div>
                        <div className='info-row'><span>字数</span><span>{wordCount} 字</span></div>
                        <div className='info-row'><span>所属文件夹</span><span className='folder-select-wrap'><select className='folder-select' value={doc.folderId || ''} onChange={(e) => void patchDoc(doc.id, { folderId: e.target.value })}><option value=''>未分类</option>{folders.filter((f) => f.spaceId === doc.spaceId).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select><ChevronDown size={12} /></span></div>
                        <div className='info-row'><span>页面图标</span><button className='text-btn' onClick={() => setIconPickerOpen((v) => !v)}>{doc.icon || '选择图标'}</button></div>
                        {!doc.icon && iconPickerOpen ? (
                          <div className='emoji-pop info-emoji-pop'>
                            <div className='emoji-grid'>{EMOJIS.map((e) => <button key={e} className='emoji-cell' onClick={() => void chooseIcon(e)}>{e}</button>)}</div>
                          </div>
                        ) : null}
                        <div className='info-row'><span>标签</span><span className='info-tags'>{doc.tags.map((t) => <span key={t} className='tag-chip'>#{t}<button title='移除标签' onClick={() => void removeTag(t)}><X size={11} /></button></span>)}<input className='tag-input' value={tagInput} onChange={(e) => setTagInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); void addTag(); } }} placeholder='添加标签' /></span></div>
                        <div className='info-row'><span>收藏</span><button className='text-btn' onClick={() => void patchDoc(doc.id, { isStarred: !doc.isStarred })}>{doc.isStarred ? '取消收藏' : '收藏文档'}</button></div>
                        <div className='info-row'><span>置顶</span><button className='text-btn' onClick={() => void patchDoc(doc.id, { pinned: !doc.pinned })}>{doc.pinned ? '取消置顶' : '置顶到顶部'}</button></div>
                        <div className='panel-label'>动作</div>
                        <button className='panel-action' onClick={() => void copyDoc()}><Copy size={15} /> 复制文档</button>
                        <button className='panel-action' onClick={exportMarkdown}><Download size={15} /> 导出 Markdown</button>
                        <button className='panel-action' onClick={exportJson}><Download size={15} /> 导出 JSON</button>
                        <button className='panel-action' onClick={exportHtml}><Download size={15} /> 导出 HTML</button>
                        <button className='panel-action' onClick={() => window.print()}><FileText size={15} /> 打印 / 导出 PDF</button>
                        <button className='panel-action' onClick={() => void openVersions()}><History size={15} /> 版本历史</button>
                        <button className='panel-action danger' onClick={() => void deleteDoc()}><Trash2 size={15} /> 删除文档</button>
                        <div className='panel-hint'>对比 Craft：作者 / 备份 / 文档审查（语法、结构、语气、清晰度）等未提供。</div>
                      </div>
                    ) : (
                      <div className='panel-body'>
                        <div className='panel-label'>操作</div>
                        <button className='panel-action' onClick={() => { setInspectorOpen(false); titleInputRef.current?.focus(); titleInputRef.current?.select(); }}><Pencil size={15} /> 重命名</button>
                        <button className='panel-action' onClick={() => void copyDoc()}><Copy size={15} /> 复制为新文档</button>
                        <button className='panel-action' onClick={() => void patchDoc(doc.id, { isStarred: !doc.isStarred })}><Star size={15} /> {doc.isStarred ? '取消收藏' : '收藏文档'}</button>
                        <button className='panel-action' onClick={() => void openVersions()}><History size={15} /> 版本历史</button>
                        <button className='panel-action' onClick={() => { showToast('请使用浏览器查找：Ctrl/⌘ + F'); }}><Search size={15} /> 在页面中查找</button>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}
            {selCapsule ? (
              <>
                <div className='sel-capsule' onMouseDown={(e) => e.preventDefault()}>
                  <button title='添加回应' onClick={openReactionPicker}><SmilePlus size={19} /></button>
                  <button title='添加评论' onClick={openCommentComposer}><MessageSquarePlus size={19} /></button>
                  {selCapsule.tableMerge ? <button title='合并单元格' className='sel-table-merge' onClick={mergeSelectedTableCells}>合并</button> : null}
                  <span className='sel-divider' />
                  <button title='打开助手' onClick={() => showToast('AI 助手尚未接入：当前版本未配置模型服务')}><span className='sel-arrow'><ArrowRight size={14} /></span></button>
                  <span className='sel-divider' />
                  <button title='更多' onClick={() => setCapsuleMoreOpen((v) => !v)}><MoreHorizontal size={19} /></button>
                </div>
                {capsuleMoreOpen ? (
                  <div className='sel-more-menu' onMouseDown={(e) => e.preventDefault()}>
                    <button onClick={() => { toggleInline('bold'); setCapsuleMoreOpen(false); }}><Bold size={14} /> 加粗</button>
                    <button onClick={() => { toggleInline('italic'); setCapsuleMoreOpen(false); }}><Italic size={14} /> 斜体</button>
                    <button onClick={() => { toggleInline('underline'); setCapsuleMoreOpen(false); }}><Underline size={14} /> 下划线</button>
                    <button onClick={() => { toggleInline('strike'); setCapsuleMoreOpen(false); }}><Strikethrough size={14} /> 删除线</button>
                    <button onClick={() => { toggleInline('code'); setCapsuleMoreOpen(false); }}><Code size={14} /> 代码</button>
                    <button onClick={() => { navigator.clipboard?.writeText(selCapsule.quote).then(() => showToast('已复制')).catch(() => {}); setCapsuleMoreOpen(false); }}><Copy size={14} /> 复制选中文字</button>
                    <button onClick={() => { clearInlineFormatting(); setCapsuleMoreOpen(false); }}><Eraser size={14} /> 清除格式</button>
                  </div>
                ) : null}
              </>
            ) : null}
            {commentComposer ? (
              <div className='comment-composer' role='dialog' aria-label='添加评论'>
                <div className='comment-composer-quote'>“{commentComposer.quote}”</div>
                <textarea autoFocus rows={3} placeholder='写下评论…' aria-label='评论内容' value={commentText} onChange={(e) => setCommentText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setCommentComposer(null); setCommentText(''); } if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); submitComment(); } }} />
                <div className='comment-composer-actions'>
                  <button type='button' onClick={() => { setCommentComposer(null); setCommentText(''); }}>取消</button>
                  <button type='button' className='comment-send' disabled={!commentText.trim()} onClick={submitComment}>发送</button>
                </div>
              </div>
            ) : null}
            {reactionFor ? (
              <div className='reaction-picker' role='dialog' aria-label='添加回应'>
                <div className='reaction-picker-head'>选择回应</div>
                <div className='reaction-options'>
                  {REACTIONS.map((emoji) => <button key={emoji} type='button' title={'回应 ' + emoji} onClick={() => addReaction(emoji)}>{emoji}</button>)}
                </div>
                <button type='button' className='reaction-cancel' onClick={() => setReactionFor(null)}>取消</button>
              </div>
            ) : null}
            {shareOpen && doc ? (
              <div className='cw-share-backdrop' onClick={() => setShareOpen(false)}>
                <div className='cw-share-panel' role='dialog' aria-label='共享文档' onClick={(e) => e.stopPropagation()}>
                  <div className='cw-share-head'>
                    <div>
                      <div className='cw-share-title'>共享文档</div>
                      <div className='cw-share-sub'>{doc.title || '未命名文档'}</div>
                    </div>
                    <button type='button' className='cw-share-close' title='关闭' aria-label='关闭共享面板' onClick={() => setShareOpen(false)}><X size={16} /></button>
                  </div>
                  <div className='cw-share-field'>
                    <input type='text' readOnly aria-label='文档链接' value={window.location.origin + '/doc/' + encodeURIComponent(doc.id)} onFocus={(e) => e.currentTarget.select()} />
                    <button type='button' className='cw-share-copy' onClick={() => void copyShareLink()}>{shareCopied ? <Check size={14} /> : <Copy size={14} />} {shareCopied ? '已复制' : '复制链接'}</button>
                  </div>
                  <div className='cw-share-hint'>本项目为本地自托管版本，不提供协作者邀请或权限管理。可复制链接，或导出后分享。</div>
                  <div className='cw-share-actions'>
                    <button type='button' onClick={() => { exportHtml(); }}><Download size={14} /> 导出 HTML</button>
                    <button type='button' onClick={() => { exportMarkdown(); }}><Download size={14} /> 导出 Markdown</button>
                    <button type='button' onClick={() => { setShareOpen(false); window.setTimeout(() => window.print(), 50); }}><FileText size={14} /> 打印 / PDF</button>
                  </div>
                </div>
              </div>
            ) : null}
            {inlineMathOpen ? (
              <div className='cw-reminder-backdrop' onClick={() => setInlineMathOpen(false)}>
                <div className='cw-reminder-panel' role='dialog' aria-label='插入行内公式' onClick={(e) => e.stopPropagation()}>
                  <div className='cw-reminder-title'>行内公式</div>
                  <div className='cw-reminder-sub'>在当前光标处插入 LaTeX 公式，插入后点击公式可再次编辑</div>
                  <input aria-label='行内公式 LaTeX' autoFocus value={inlineMathDraft} placeholder='例如 E = mc^2' onChange={(e) => setInlineMathDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); insertInlineMath(); } if (e.key === 'Escape') setInlineMathOpen(false); }} />
                  <div className='cw-reminder-actions'>
                    <button type='button' onClick={() => setInlineMathOpen(false)}>取消</button>
                    <button type='button' className='cw-reminder-save' onClick={insertInlineMath}>插入公式</button>
                  </div>
                </div>
              </div>
            ) : null}
        </>
      ) : null}
      </div>

      {templateOpen ? <TemplateModal templates={templates} loading={showLoadingTemplates} usingId={usingTemplateId} onClose={() => setTemplateOpen(false)} onUse={useTemplate} /> : null}
      {quickOpen ? (
        <div className='quick-backdrop' onClick={() => setQuickOpen(false)}>
          <div className='quick-panel' role='dialog' aria-label='快速打开' onClick={(e) => e.stopPropagation()}>
            <div className='quick-input-row'>
              <Search size={17} />
              <input autoFocus value={quickQuery} onChange={(e) => { setQuickQuery(e.target.value); setQuickIndex(0); }} placeholder='搜索文档，或输入关键词…' aria-label='快速打开' onKeyDown={(e) => {
                const total = quickQuery.trim() ? quickResults.length : quickActions.length;
                if (e.key === 'Escape') { e.preventDefault(); setQuickOpen(false); }
                else if (e.key === 'ArrowDown') { e.preventDefault(); setQuickIndex((i) => (total ? (i + 1) % total : 0)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setQuickIndex((i) => (total ? (i - 1 + total) % total : 0)); }
                else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (quickQuery.trim()) { const target = quickResults[quickIndex]; if (target) { setQuickOpen(false); openFromList(target); } }
                  else { const a = quickActions[quickIndex]; if (a) { setQuickOpen(false); a.run(); } }
                }
              }} />
              {quickBusy ? <Loader2 size={15} className='spin' /> : <span className='quick-esc'>ESC</span>}
            </div>
            <div className='quick-list'>
              {quickQuery.trim() ? (
                quickBusy && quickResults.length === 0 ? <div className='quick-empty'>正在搜索…</div>
                  : quickResults.length === 0 ? <div className='quick-empty'>没有匹配「{quickQuery.trim()}」的文档</div>
                    : quickResults.map((r, i) => (
                      <button key={r.id} className={'quick-item' + (i === quickIndex ? ' active' : '')} onMouseEnter={() => setQuickIndex(i)} onClick={() => { setQuickOpen(false); openFromList(r); }}>
                        <span className='quick-item-icon'>{r.icon || <FileText size={15} />}</span>
                        <span className='quick-item-main'>
                          <span className='quick-item-title'>{highlightMatch(r.title || '未命名文档', quickQuery)}</span>
                          <span className='quick-item-sub'>{highlightMatch(r.snippet || r.preview || '', quickQuery)}</span>
                        </span>
                      </button>
                    ))
              ) : (
                <>
                  <div className='quick-section'>快捷操作</div>
                  {quickActions.map((a, i) => (
                    <button key={a.key} className={'quick-item' + (i === quickIndex ? ' active' : '')} onMouseEnter={() => setQuickIndex(i)} onClick={() => { setQuickOpen(false); a.run(); }}>
                      <span className='quick-item-icon'>{a.icon}</span>
                      <span className='quick-item-main'>
                        <span className='quick-item-title'>{a.label}</span>
                        <span className='quick-item-sub'>{a.hint}</span>
                      </span>
                    </button>
                  ))}
                </>
              )}
            </div>
            <div className='quick-foot'><span>↑↓ 选择</span><span>↵ 打开</span><span>esc 关闭</span><span className='quick-foot-right'>搜索全部文档</span></div>
          </div>
        </div>
      ) : null}
      {linkPickerOpen ? (
        <div className='modal-backdrop' onClick={() => setLinkPickerOpen(false)}>
          <div className='modal link-modal' onClick={(e) => e.stopPropagation()}>
            <div className='modal-head'>
              <div><h2>插入页面链接</h2><p>选择要链接到的文档</p></div>
              <button className='icon-btn' onClick={() => setLinkPickerOpen(false)}><X size={18} /></button>
            </div>
            <div className='link-list'>
              {docs.filter((d) => d.id !== doc?.id).map((d) => (
                <button key={d.id} className='link-row' onClick={() => { insertPartial({ type: 'pageLink', props: { docId: d.id, title: d.title || '未命名文档', icon: d.icon || '📄' } }); setLinkPickerOpen(false); }}>
                  <span>{d.icon || '📄'}</span>{d.title || '未命名文档'}
                </button>
              ))}
              {docs.filter((d) => d.id !== doc?.id).length === 0 ? <div className='section-empty'>还没有其他文档可链接</div> : null}
            </div>
          </div>
        </div>
      ) : null}
      {trashOpen ? (
        <div className='modal-backdrop' onClick={() => setTrashOpen(false)}>
          <div className='modal trash-modal' onClick={(e) => e.stopPropagation()}>
            <div className='modal-head'>
              <div><h2>回收站</h2><p>删除的文档会先移入这里，可恢复或永久删除</p></div>
              <button className='icon-btn' onClick={() => setTrashOpen(false)}><X size={18} /></button>
            </div>
            {trashBusy ? <div className='modal-loading'><Loader2 size={18} className='spin' /> 正在读取回收站…</div>
              : trashDocs.length === 0 ? <div className='modal-loading'>回收站是空的</div>
              : (
                <div className='trash-list'>
                  {trashDocs.map((m) => (
                    <div key={m.id} className='trash-row'>
                      <span className='trash-icon'>{m.icon || '📄'}</span>
                      <div className='trash-info'>
                        <div className='trash-title'>{m.title || '未命名文档'}</div>
                        <div className='trash-meta'>删除于 {new Date(m.deletedAt).toLocaleString('zh-CN')}</div>
                      </div>
                      <button className='ghost-btn bordered' disabled={trashBusy} onClick={() => void restoreFromTrash(m.id)}>恢复</button>
                      <button className='ghost-btn bordered trash-danger' disabled={trashBusy} onClick={() => void deleteForever(m)}>永久删除</button>
                    </div>
                  ))}
                </div>
              )}
          </div>
        </div>
      ) : null}
      {versionsOpen && doc ? (
        <div className='modal-backdrop' onClick={() => setVersionsOpen(false)}>
          <div className='modal version-modal' onClick={(e) => e.stopPropagation()}>
            <div className='modal-head'>
              <div><h2>版本历史</h2><p>编辑时会自动保留快照（5 分钟内不重复），也可以手动创建</p></div>
              <div className='version-head-actions'>
                <button className='pill-btn' disabled={versionsBusy} onClick={() => void createVersion()}><Plus size={14} /> 创建快照</button>
                <button className='icon-btn' onClick={() => setVersionsOpen(false)}><X size={18} /></button>
              </div>
            </div>
            {versionsBusy && versions.length === 0 ? <div className='modal-loading'><Loader2 size={18} className='spin' /> 正在读取版本…</div>
              : versions.length === 0 ? <div className='modal-loading'>还没有历史快照。编辑文档后会自动生成，或点击右上角「创建快照」。</div>
              : (
                <div className='trash-list'>
                  {versions.map((v) => (
                    <div key={v.id} className='trash-row'>
                      <span className='trash-icon'><History size={16} /></span>
                      <div className='trash-info'>
                        <div className='trash-title'>{v.title || '未命名文档'} <span className='version-reason'>{v.reason === 'manual' ? '手动快照' : v.reason === 'before-restore' ? '恢复前备份' : '自动快照'}</span></div>
                        <div className='trash-meta'>{new Date(v.createdAt).toLocaleString('zh-CN')} · {v.textLength} 字符</div>
                      </div>
                      <button className='ghost-btn bordered' disabled={versionsBusy} onClick={() => void restoreVersion(v)}>恢复此版本</button>
                    </div>
                  ))}
                </div>
              )}
          </div>
        </div>
      ) : null}
      {backupsOpen ? (
        <div className='modal-backdrop' onClick={() => setBackupsOpen(false)}>
          <div className='modal trash-modal backup-modal' onClick={(e) => e.stopPropagation()}>
            <div className='modal-head'>
              <div><h2>数据备份</h2><p>每日自动备份，保留最近 10 份；可立即备份、下载或从文件恢复</p></div>
              <div className='version-head-actions'>
                <input type='file' accept='.db,application/octet-stream' style={{ display: 'none' }} ref={restoreFileRef} onChange={(e) => void restoreFromFile(e)} />
                <button className='pill-btn' disabled={backupsBusy} title='选择备份文件恢复' onClick={() => restoreFileRef.current?.click()}><Upload size={14} /> 从文件恢复</button>
                <button className='pill-btn' disabled={backupsBusy} onClick={() => void createBackup()}><Plus size={14} /> 立即备份</button>
                <button className='icon-btn' onClick={() => setBackupsOpen(false)}><X size={18} /></button>
              </div>
            </div>
            <div className='backup-note'>恢复会覆盖当前全部数据，恢复前会自动创建安全备份；上传的图片等附件不包含在数据库备份内。</div>
            {backupsBusy && backups.length === 0 ? <div className='modal-loading'><Loader2 size={18} className='spin' /> 正在读取备份…</div>
              : backups.length === 0 ? <div className='modal-loading'>还没有备份</div>
              : (
                <div className='trash-list'>
                  {backups.map((b) => (
                    <div key={b.name} className='trash-row'>
                      <span className='trash-icon'><Database size={16} /></span>
                      <div className='trash-info'>
                        <div className='trash-title'>{b.name}</div>
                        <div className='trash-meta'>{new Date(b.createdAt).toLocaleString('zh-CN')} · {(b.size / 1024).toFixed(0)} KB</div>
                      </div>
                      <button className='ghost-btn bordered backup-restore' disabled={backupsBusy} title='用这个备份覆盖当前数据' onClick={() => void restoreBackup(b.name)}>恢复</button>
                      <a className='ghost-btn bordered' href={'/api/backups/' + encodeURIComponent(b.name)} download={b.name}>下载</a>
                    </div>
                  ))}
                </div>
              )}
          </div>
        </div>
      ) : null}
      {toast ? <div className={'toast ' + toast.kind}>{toast.kind === 'err' ? <AlertCircle size={15} /> : <Check size={15} />}{toast.msg}</div> : null}
      {tablePickerOpen ? (
        <div className='cw-table-backdrop' onClick={() => setTablePickerOpen(false)}>
          <div className='cw-table-picker' role='dialog' aria-label='插入表格' onClick={(e) => e.stopPropagation()}>
            <div className='cw-table-picker-head'><span>插入表格</span><span>{tableHover.rows} × {tableHover.cols}</span></div>
            <div className='cw-table-picker-grid' onMouseLeave={() => setTableHover({ rows: 2, cols: 3 })}>
              {Array.from({ length: 9 }, (_, r) => Array.from({ length: 9 }, (_, c) => (
                <button key={r + '-' + c} type='button' aria-label={`${r + 1} 行 ${c + 1} 列`} className={'cw-table-picker-cell' + (r < tableHover.rows && c < tableHover.cols ? ' active' : '')} onMouseEnter={() => setTableHover({ rows: r + 1, cols: c + 1 })} onClick={() => {
                  setTablePickerOpen(false);
                  insertPartial({ type: 'table', content: { type: 'tableContent', rows: Array.from({ length: r + 1 }, () => ({ cells: Array.from({ length: c + 1 }, () => '') })) } });
                }} />
              )))}
            </div>
            <div className='cw-table-picker-hint'>点击选择行列数，最多 9 × 9</div>
            <button type='button' className='cw-table-picker-cancel' onClick={() => setTablePickerOpen(false)}>取消</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
